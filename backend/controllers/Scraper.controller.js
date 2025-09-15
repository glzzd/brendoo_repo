const scraperService = require('../services/Scraper.service');
const storeService = require('../services/Store.service');
const { validationResult } = require('express-validator');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const fsPromises = require('fs').promises;

// Configure multer for Python file uploads
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        const uploadDir = path.join(__dirname, '../uploads/python-scrapers');
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }
        cb(null, uploadDir);
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({
    storage: storage,
    limits: {
        fileSize: 10 * 1024 * 1024 // 10MB limit
    },
    fileFilter: function (req, file, cb) {
        if (path.extname(file.originalname).toLowerCase() !== '.py') {
            return cb(new Error('Only Python files (.py) are allowed'));
        }
        cb(null, true);
    }
});

// Get all scrapers for user
const getAllScrapers = async (req, res) => {
    try {
        const { page, limit, search, status, storeId } = req.query;
        const options = { page: parseInt(page), limit: parseInt(limit), search, status, storeId };
        
        const result = await scraperService.getAllScrapers(req.user.id, options);
        
        res.status(200).json({
            success: true,
            message: 'Scrapers retrieved successfully',
            data: result.scrapers,
            pagination: result.pagination
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// Get scraper by ID
const getScraperById = async (req, res) => {
    try {
        const { id } = req.params;
        const scraper = await scraperService.getScraperById(id, req.user.id);
        
        res.status(200).json({
            success: true,
            message: 'Scraper retrieved successfully',
            data: scraper
        });
    } catch (error) {
        res.status(404).json({
            success: false,
            message: error.message
        });
    }
};

// Get scraper products
const getScraperProducts = async (req, res) => {
    try {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            return res.status(400).json({
                success: false,
                message: 'Validation failed',
                errors: errors.array()
            });
        }

        const scraperId = req.params.id;
        const { page = 1, limit = 12, search = '' } = req.query;
        
        // Check if scraper exists and belongs to user
        const scraper = await scraperService.getScraperById(scraperId, req.user.id);
        if (!scraper) {
            return res.status(404).json({
                success: false,
                message: 'Scraper not found'
            });
        }

        // Read scraped data from files
        const scrapedDatasDir = path.join(__dirname, '../scraped_datas');
        
        if (!fs.existsSync(scrapedDatasDir)) {
            return res.status(404).json({
                success: false,
                message: 'No scraped data directory found'
            });
        }

        const files = fs.readdirSync(scrapedDatasDir)
            .filter(file => file.endsWith('.json'))
            .sort((a, b) => {
                const timestampA = a.replace('gosport_brands_', '').replace('.json', '');
                const timestampB = b.replace('gosport_brands_', '').replace('.json', '');
                return timestampB.localeCompare(timestampA);
            });

        if (files.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'No scraped data files found'
            });
        }

        // Read the most recent file
        const latestFile = files[0];
        const filePath = path.join(scrapedDatasDir, latestFile);
        const data = fs.readFileSync(filePath, 'utf8');
        const jsonData = JSON.parse(data);

        let products = jsonData.brands || [];

        // Apply search filter
        if (search) {
            products = products.filter(product => 
                product.name.toLowerCase().includes(search.toLowerCase())
            );
        }

        // Calculate pagination
        const totalProducts = products.length;
        const totalPages = Math.ceil(totalProducts / limit);
        const startIndex = (page - 1) * limit;
        const endIndex = startIndex + limit;
        const paginatedProducts = products.slice(startIndex, endIndex);

        res.json({
            success: true,
            data: {
                products: paginatedProducts,
                pagination: {
                    currentPage: parseInt(page),
                    totalPages,
                    totalProducts,
                    hasNextPage: page < totalPages,
                    hasPrevPage: page > 1
                },
                scraper: {
                    id: scraper._id,
                    name: scraper.name,
                    website: scraper.website
                },
                scrapingInfo: {
                    date: jsonData.scraping_date,
                    sourceUrl: jsonData.source_url,
                    totalBrands: jsonData.total_brands
                }
            },
            message: 'Products retrieved successfully'
        });
    } catch (error) {
        console.error('Error getting scraper products:', error);
        res.status(500).json({
            success: false,
            message: 'Error retrieving products',
            error: error.message
        });
    }
};

// Delete scraper
const deleteScraper = async (req, res) => {
    try {
        const { id } = req.params;
        await scraperService.deleteScraper(id, req.user.id);
        
        res.status(200).json({
            success: true,
            message: 'Scraper deleted successfully'
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// Upload Python scraper
const uploadPythonScraper = async (req, res) => {
    try {
        // Check validation errors
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
            // Clean up uploaded file if validation fails
            if (req.file) {
                fs.unlinkSync(req.file.path);
            }
            return res.status(400).json({
                success: false,
                message: 'Validation failed',
                errors: errors.array()
            });
        }

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Python file is required'
            });
        }

        const { name, description, store } = req.body;
        
        // Verify store exists and user has access
        const storeExists = await storeService.getStoreByIdService(store);
        if (!storeExists) {
            // Clean up uploaded file
            fs.unlinkSync(req.file.path);
            return res.status(404).json({
                success: false,
                message: 'Store not found or access denied'
            });
        }

        const scraperData = {
            name,
            description,
            store,
            originalFileName: req.file.originalname
        };

        const scraper = await scraperService.createPythonScraper(
            scraperData, 
            req.user.id, 
            req.file.path
        );

        res.status(201).json({
            success: true,
            message: 'Python scraper uploaded successfully',
            data: scraper
        });
    } catch (error) {
        // Clean up uploaded file on error
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }
        
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// Start a scraper
const startScraper = async (req, res) => {
    try {
        const { id: scraperId } = req.params;
        
        const result = await scraperService.startScraper(scraperId, req.user.id);
        
        res.status(200).json({
            success: true,
            message: 'Scraper started successfully',
            data: result
        });
    } catch (error) {
        console.error('Error starting scraper:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to start scraper'
        });
    }
};

// Get scraper data from scraped_datas directory
const getScraperData = async (req, res) => {
    try {
        const scrapedDatasDir = path.join(__dirname, '..', 'scraped_datas');
        
        if (!fs.existsSync(scrapedDatasDir)) {
            return res.status(404).json({
                success: false,
                message: 'Scraped data directory not found'
            });
        }

        // Get all JSON files in the directory
        const files = fs.readdirSync(scrapedDatasDir)
            .filter(file => file.startsWith('gosport_brands_') && file.endsWith('.json'))
            .sort((a, b) => {
                // Sort by timestamp in filename (newest first)
                const timestampA = a.replace('gosport_brands_', '').replace('.json', '');
                const timestampB = b.replace('gosport_brands_', '').replace('.json', '');
                return timestampB.localeCompare(timestampA);
            });

        if (files.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'No scraper data files found'
            });
        }

        // Read the most recent file
        const latestFile = files[0];
        const filePath = path.join(scrapedDatasDir, latestFile);
        const data = fs.readFileSync(filePath, 'utf8');
        const jsonData = JSON.parse(data);

        res.json({
            success: true,
            data: jsonData,
            message: 'Scraper data retrieved successfully',
            filename: latestFile
        });
    } catch (error) {
        console.error('Error reading scraper data:', error);
        res.status(500).json({
            success: false,
            message: 'Error reading scraper data',
            error: error.message
        });
    }
};

module.exports = {
    getAllScrapers,
    getScraperById,
    deleteScraper,
    uploadPythonScraper,
    startScraper,
    getScraperData,
    getScraperProducts,
    upload // Export multer middleware
};