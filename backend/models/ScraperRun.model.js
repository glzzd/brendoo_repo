const mongoose = require("mongoose");

const ScraperRunSchema = new mongoose.Schema(
    {
        scraper: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Scraper",
            required: true,
        },
        store: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Store",
            required: true,
        },
        startTime: {
            type: Date,
            required: true,
            default: Date.now
        },
        endTime: {
            type: Date
        },
        status: {
            type: String,
            enum: ["running", "success", "failed", "partial", "cancelled"],
            default: "running"
        },
        progress: {
            currentPage: {
                type: Number,
                default: 1
            },
            totalPages: {
                type: Number,
                default: 1
            },
            processedUrls: {
                type: Number,
                default: 0
            },
            totalUrls: {
                type: Number,
                default: 0
            },
            percentage: {
                type: Number,
                default: 0
            }
        },
        results: {
            productsScraped: {
                type: Number,
                default: 0
            },
            productsUpdated: {
                type: Number,
                default: 0
            },
            productsCreated: {
                type: Number,
                default: 0
            },
            duplicatesSkipped: {
                type: Number,
                default: 0
            },
            errorsCount: {
                type: Number,
                default: 0
            }
        },
        errors: [{
            message: {
                type: String,
                required: true
            },
            url: String,
            timestamp: {
                type: Date,
                default: Date.now
            },
            stack: String,
            severity: {
                type: String,
                enum: ["low", "medium", "high", "critical"],
                default: "medium"
            }
        }],
        logs: [{
            level: {
                type: String,
                enum: ["info", "warn", "error", "debug"],
                default: "info"
            },
            message: {
                type: String,
                required: true
            },
            timestamp: {
                type: Date,
                default: Date.now
            },
            data: mongoose.Schema.Types.Mixed
        }],
        configuration: {
            // Snapshot of scraper configuration at run time
            targetUrl: String,
            selectors: mongoose.Schema.Types.Mixed,
            filters: mongoose.Schema.Types.Mixed,
            pagination: mongoose.Schema.Types.Mixed
        },
        metadata: {
            userAgent: String,
            ipAddress: String,
            proxyUsed: Boolean,
            browserVersion: String,
            executionEnvironment: {
                type: String,
                enum: ["local", "cloud", "docker"],
                default: "local"
            }
        },
        triggeredBy: {
            type: String,
            enum: ["manual", "schedule", "api", "webhook"],
            default: "manual"
        },
        owner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        }
    },
    { timestamps: true }
);

// Indexes for better performance
ScraperRunSchema.index({ scraper: 1, createdAt: -1 });
ScraperRunSchema.index({ store: 1, createdAt: -1 });
ScraperRunSchema.index({ owner: 1, createdAt: -1 });
ScraperRunSchema.index({ status: 1 });
ScraperRunSchema.index({ startTime: -1 });
ScraperRunSchema.index({ endTime: -1 });

// Methods
ScraperRunSchema.methods.updateProgress = function(progressData) {
    Object.assign(this.progress, progressData);
    
    // Calculate percentage
    if (this.progress.totalUrls > 0) {
        this.progress.percentage = Math.round(
            (this.progress.processedUrls / this.progress.totalUrls) * 100
        );
    }
    
    return this.save();
};

ScraperRunSchema.methods.addLog = function(level, message, data = null) {
    this.logs.push({
        level,
        message,
        data,
        timestamp: new Date()
    });
    
    // Keep only last 1000 logs to prevent document size issues
    if (this.logs.length > 1000) {
        this.logs = this.logs.slice(-1000);
    }
    
    return this.save();
};

ScraperRunSchema.methods.addError = function(message, url = null, stack = null, severity = 'medium') {
    this.errors.push({
        message,
        url,
        stack,
        severity,
        timestamp: new Date()
    });
    
    this.results.errorsCount += 1;
    
    return this.save();
};

ScraperRunSchema.methods.complete = function(status = 'success') {
    this.status = status;
    this.endTime = new Date();
    this.progress.percentage = 100;
    
    return this.save();
};

// Virtual for duration
ScraperRunSchema.virtual('duration').get(function() {
    if (!this.endTime || !this.startTime) return null;
    return this.endTime - this.startTime;
});

// Virtual for success rate
ScraperRunSchema.virtual('successRate').get(function() {
    const total = this.results.productsScraped + this.results.errorsCount;
    if (total === 0) return 0;
    return Math.round((this.results.productsScraped / total) * 100);
});

module.exports = mongoose.model("ScraperRun", ScraperRunSchema);