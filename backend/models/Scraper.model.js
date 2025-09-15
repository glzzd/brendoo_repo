const mongoose = require("mongoose");

const ScraperSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },
        description: {
            type: String,
            trim: true,
        },
        store: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Store",
            required: true,
        },
        targetUrl: {
            type: String,
            required: true,
            trim: true,
        },
        scraperType: {
            type: String,
            enum: ["product", "category", "search", "custom", "brand_list", "python_script"],
            default: "product"
        },
        status: {
            type: String,
            enum: ["active", "inactive", "running", "completed", "error"],
            default: "inactive"
        },
        schedule: {
            enabled: {
                type: Boolean,
                default: false
            },
            interval: {
                type: String,
                enum: ["manual", "hourly", "daily", "weekly", "monthly"],
                default: "manual"
            },
            nextRun: {
                type: Date
            }
        },
        configuration: {
            // Scraper-specific configuration
            selectors: {
                title: String,
                price: String,
                description: String,
                image: String,
                availability: String,
                category: String,
                brand: String,
                sku: String,
                rating: String,
                reviews: String,
                custom: [{
                    name: String,
                    selector: String,
                    attribute: String // text, href, src, etc.
                }]
            },
            pagination: {
                enabled: {
                    type: Boolean,
                    default: false
                },
                nextButtonSelector: String,
                maxPages: {
                    type: Number,
                    default: 10
                }
            },
            filters: {
                minPrice: Number,
                maxPrice: Number,
                categories: [String],
                brands: [String],
                excludeKeywords: [String],
                includeKeywords: [String]
            },
            headers: {
                userAgent: {
                    type: String,
                    default: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
                },
                referer: String,
                custom: [{
                    key: String,
                    value: String
                }]
            },
            delays: {
                pageLoad: {
                    type: Number,
                    default: 3000
                },
                betweenRequests: {
                    type: Number,
                    default: 1000
                },
                randomDelay: {
                    type: Boolean,
                    default: true
                }
            },
            proxy: {
                enabled: {
                    type: Boolean,
                    default: false
                },
                host: String,
                port: Number,
                username: String,
                password: String
            },
            pythonFile: {
                originalName: String,
                fileName: String,
                filePath: String,
                uploadDate: Date
            }
        },
        statistics: {
            totalRuns: {
                type: Number,
                default: 0
            },
            successfulRuns: {
                type: Number,
                default: 0
            },
            failedRuns: {
                type: Number,
                default: 0
            },
            totalProductsScraped: {
                type: Number,
                default: 0
            },
            lastRun: {
                startTime: Date,
                endTime: Date,
                status: {
                    type: String,
                    enum: ["success", "failed", "partial", "cancelled"]
                },
                productsScraped: {
                    type: Number,
                    default: 0
                },
                errors: [{
                    message: String,
                    timestamp: Date,
                    url: String
                }]
            },
            averageRunTime: {
                type: Number,
                default: 0
            }
        },
        owner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        isTemplate: {
            type: Boolean,
            default: false
        },
        templateCategory: {
            type: String,
            enum: ["ecommerce", "marketplace", "blog", "news", "social", "custom"]
        },
        // Python scraper specific fields
        pythonScript: {
            fileName: {
                type: String,
                trim: true
            },
            originalName: {
                type: String,
                trim: true
            },
            filePath: {
                type: String,
                trim: true
            },
            fileSize: {
                type: Number
            },
            uploadedAt: {
                type: Date
            },
            requirements: [{
                package: String,
                version: String
            }],
            entryPoint: {
                type: String,
                default: "main"
            },
            parameters: {
                type: mongoose.Schema.Types.Mixed,
                default: {}
            }
        }
    },
    { timestamps: true }
);

// Indexes for better performance
ScraperSchema.index({ store: 1 });
ScraperSchema.index({ owner: 1 });
ScraperSchema.index({ status: 1 });
ScraperSchema.index({ "schedule.nextRun": 1 });
ScraperSchema.index({ scraperType: 1 });
ScraperSchema.index({ isTemplate: 1 });
ScraperSchema.index({ name: "text", description: "text" });

// Virtual for run history
ScraperSchema.virtual('runHistory', {
    ref: 'ScraperRun',
    localField: '_id',
    foreignField: 'scraper'
});

// Methods
ScraperSchema.methods.updateStatistics = function(runData) {
    this.statistics.totalRuns += 1;
    
    if (runData.status === 'success') {
        this.statistics.successfulRuns += 1;
    } else {
        this.statistics.failedRuns += 1;
    }
    
    this.statistics.totalProductsScraped += runData.productsScraped || 0;
    this.statistics.lastRun = runData;
    
    // Calculate average run time
    if (runData.endTime && runData.startTime) {
        const runTime = runData.endTime - runData.startTime;
        this.statistics.averageRunTime = 
            (this.statistics.averageRunTime * (this.statistics.totalRuns - 1) + runTime) / this.statistics.totalRuns;
    }
    
    return this.save();
};

ScraperSchema.methods.scheduleNextRun = function() {
    if (!this.schedule.enabled) return;
    
    const now = new Date();
    let nextRun = new Date(now);
    
    switch (this.schedule.interval) {
        case 'hourly':
            nextRun.setHours(now.getHours() + 1);
            break;
        case 'daily':
            nextRun.setDate(now.getDate() + 1);
            break;
        case 'weekly':
            nextRun.setDate(now.getDate() + 7);
            break;
        case 'monthly':
            nextRun.setMonth(now.getMonth() + 1);
            break;
        default:
            return;
    }
    
    this.schedule.nextRun = nextRun;
    return this.save();
};

module.exports = mongoose.model("Scraper", ScraperSchema);