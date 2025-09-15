const Scraper = require('../models/Scraper.model');
const Store = require('../models/Store.model');
const ScraperRun = require('../models/ScraperRun.model');
const webSocketService = require('./WebSocket.service');
const path = require('path');
const fs = require('fs');
const fsPromises = require('fs').promises;
const { exec } = require('child_process');
const { promisify } = require('util');
const execAsync = promisify(exec);

class ScraperService {
    constructor() {
        // Simple service for Python scraper management
    }

    // Get all scrapers for user
    async getAllScrapers(userId, options = {}) {
        try {
            const { page = 1, limit = 10, search, status, storeId } = options;
            const skip = (page - 1) * limit;

            // Build query
            const query = { owner: userId };
            
            if (search) {
                query.$or = [
                    { name: { $regex: search, $options: 'i' } },
                    { description: { $regex: search, $options: 'i' } }
                ];
            }
            
            if (status) {
                query.status = status;
            }
            
            if (storeId) {
                query.store = storeId;
            }

            const scrapers = await Scraper.find(query)
                .populate('store', 'name website')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit);

            const total = await Scraper.countDocuments(query);

            return {
                scrapers,
                pagination: {
                    currentPage: page,
                    totalPages: Math.ceil(total / limit),
                    totalItems: total,
                    itemsPerPage: limit
                }
            };
        } catch (error) {
            throw new Error(`Failed to get scrapers: ${error.message}`);
        }
    }

    // Get scraper by ID
    async getScraperById(scraperId, userId) {
        try {
            const scraper = await Scraper.findOne({ _id: scraperId, owner: userId })
                .populate('store', 'name website');
            
            if (!scraper) {
                throw new Error('Scraper not found');
            }
            
            return scraper;
        } catch (error) {
            throw new Error(`Failed to get scraper: ${error.message}`);
        }
    }

    // Create Python scraper
    async createPythonScraper(scraperData, userId, filePath) {
        try {
            // Verify store ownership
            const store = await Store.findOne({ _id: scraperData.store, owner: userId });
            if (!store) {
                throw new Error('Store not found or access denied');
            }

            const scraper = new Scraper({
                name: scraperData.name,
                description: scraperData.description || '',
                store: scraperData.store,
                owner: userId,
                targetUrl: 'python://script', // Default URL for Python scripts
                scraperType: 'python_script',
                status: 'inactive',
                configuration: {
                    pythonFile: {
                        originalName: scraperData.originalFileName,
                        fileName: path.basename(filePath),
                        filePath: filePath,
                        uploadDate: new Date()
                    }
                }
            });

            await scraper.save();
            return scraper;
        } catch (error) {
            // Clean up uploaded file if scraper creation fails
            if (filePath && fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
            throw new Error(`Failed to create Python scraper: ${error.message}`);
        }
    }

    // Delete scraper
    async deleteScraper(scraperId, userId) {
        try {
            const scraper = await Scraper.findOneAndDelete({ _id: scraperId, owner: userId });
            
            if (!scraper) {
                throw new Error('Scraper not found');
            }

            // Delete associated Python file if exists
            if (scraper.scraperType === 'python_script' && 
                scraper.configuration?.pythonFile?.filePath) {
                const filePath = scraper.configuration.pythonFile.filePath;
                if (fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                }
            }

            return scraper;
        } catch (error) {
            throw new Error(`Failed to delete scraper: ${error.message}`);
        }
    }

    async startScraper(scraperId, userId) {
        try {
            // Get scraper and verify ownership
            const scraper = await Scraper.findById(scraperId);
            if (!scraper) {
                throw new Error('Scraper not found');
            }

            if (scraper.owner.toString() !== userId) {
                throw new Error('Unauthorized access to scraper');
            }

            // Check if scraper is Python type
            if (scraper.scraperType !== 'python_script') {
                throw new Error('Only Python scrapers can be executed');
            }

            // Get Python file path
            const pythonFilePath = scraper.configuration?.pythonFile?.filePath;
            if (!pythonFilePath) {
                throw new Error('Python file path not found');
            }
            
            // Normalize path for Windows compatibility
            const normalizedPath = path.normalize(pythonFilePath);
            if (!fs.existsSync(normalizedPath)) {
                throw new Error(`Python file not found at: ${normalizedPath}`);
            }

            // Update scraper status to running
            scraper.status = 'running';
            await scraper.save();

            // Emit WebSocket event for scraper start
            webSocketService.emitScraperStatus(scraperId, 'running', {
                message: 'Scraper başladı',
                startTime: new Date().toISOString()
            });

            // Create scraper run record
            const scraperRun = new ScraperRun({
                scraper: scraperId,
                store: scraper.store,
                owner: userId,
                status: 'running',
                startTime: new Date(),
                logs: [{
                    level: 'info',
                    message: 'Scraper execution started',
                    timestamp: new Date()
                }]
            });
            await scraperRun.save();

            // Execute Python script asynchronously to avoid blocking
            this.executePythonScript(scraperId, normalizedPath, scraperRun._id)
                .then(() => {
                    console.log('Python script execution completed for scraper:', scraperId);
                })
                .catch((error) => {
                    console.error('Python script execution failed for scraper:', scraperId, error);
                });

            return {
                runId: scraperRun._id,
                status: 'started',
                message: 'Scraper execution started'
            };

        } catch (error) {
            throw new Error(`Failed to start scraper: ${error.message}`);
        }
    }

    async executePythonScript(scraperId, normalizedPath, runId) {
        try {
            const scraper = await Scraper.findById(scraperId);
            const scraperRun = await ScraperRun.findById(runId);

            // Check if Python is available
            let pythonCommand = 'python';
            try {
                await execAsync('python --version');
            } catch {
                try {
                    await execAsync('python3 --version');
                    pythonCommand = 'python3';
                } catch {
                    try {
                        await execAsync('py --version');
                        pythonCommand = 'py';
                    } catch {
                        throw new Error('Python is not installed or not available in PATH. Please install Python to run Python scrapers.');
                    }
                }
            }
            
            // Execute Python file
            const { stdout, stderr } = await execAsync(`${pythonCommand} "${normalizedPath}"`, { 
                env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
            });
                
            let result = null;
            try {
                // Try to parse stdout as JSON
                result = JSON.parse(stdout);
                
                // Save JSON result to scraped_datas folder
                const scrapedDatasDir = path.join(__dirname, '..', 'scraped_datas');
                
                // Create scraped_datas directory if it doesn't exist
                if (!fs.existsSync(scrapedDatasDir)) {
                    fs.mkdirSync(scrapedDatasDir, { recursive: true });
                }
                
                const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
                const filename = `gosport_brands_${timestamp}.json`;
                const filepath = path.join(scrapedDatasDir, filename);
                
                await fsPromises.writeFile(filepath, JSON.stringify(result, null, 2));
                console.log('JSON file saved successfully:', filepath);
                    
            } catch (parseError) {
                // If not JSON, return as text
                result = { output: stdout, type: 'text' };
            }

            // Update scraper run with success
            scraperRun.status = 'success';
            scraperRun.endTime = new Date();
            scraperRun.result = result;
            scraperRun.logs.push({
                level: 'info',
                message: 'Scraper executed successfully',
                timestamp: new Date()
            });
            await scraperRun.save();

            // Update scraper status
            scraper.status = 'completed';
            scraper.lastRun = new Date();
            await scraper.save();

            // Emit WebSocket event for scraper completion
            console.log('Emitting scraper completion event for:', scraperId);
            webSocketService.emitScraperStatus(scraperId, 'completed', {
                message: '🏁 Scraper tamamlandı!',
                endTime: new Date().toISOString(),
                result: result
            });
            console.log('WebSocket completion event emitted successfully');

        } catch (execError) {
            // Update scraper run with error
            scraperRun.status = 'failed';
            scraperRun.endTime = new Date();
            scraperRun.error = execError.message;
            scraperRun.logs.push({
                level: 'error',
                message: execError.message,
                timestamp: new Date()
            });
            await scraperRun.save();

            // Update scraper status
            scraper.status = 'inactive';
            await scraper.save();

            // Emit WebSocket event for scraper error
            webSocketService.emitScraperStatus(scraperId, 'error', {
                message: 'Scraper failed',
                error: execError.message,
                endTime: new Date().toISOString()
            });

            console.error('Python execution failed:', execError);
        }
    }
}

module.exports = new ScraperService();