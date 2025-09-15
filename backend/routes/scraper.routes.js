const express = require('express');
const { body, param, query } = require('express-validator');
const {
    getAllScrapers,
    getScraperById,
    deleteScraper,
    uploadPythonScraper,
    startScraper,
    getScraperData,
    getScraperProducts,
    upload
} = require('../controllers/Scraper.controller');
const auth = require('../middlewares/authMiddleware');

const router = express.Router();

// Validation middleware
const idValidation = [
    param('id')
        .isMongoId()
        .withMessage('Invalid scraper ID')
];

const paginationValidation = [
    query('page')
        .optional()
        .isInt({ min: 1 })
        .withMessage('Page must be a positive integer'),
    query('limit')
        .optional()
        .isInt({ min: 1, max: 100 })
        .withMessage('Limit must be between 1 and 100')
];

const uploadPythonValidation = [
    body('name')
        .notEmpty()
        .withMessage('Scraper name is required')
        .isLength({ min: 3, max: 100 })
        .withMessage('Name must be between 3 and 100 characters'),
    body('description')
        .optional()
        .isLength({ max: 500 })
        .withMessage('Description cannot exceed 500 characters'),
    body('store')
        .notEmpty()
        .withMessage('Store ID is required')
        .isMongoId()
        .withMessage('Invalid store ID')
];

// Routes

// Get all scrapers
router.get('/', 
    auth, 
    paginationValidation,
    getAllScrapers
);

// Get scraper by ID
router.get('/:id', 
    auth, 
    idValidation,
    getScraperById
);

// Upload Python scraper
router.post('/upload-python',
    auth,
    upload.single('pythonFile'),
    uploadPythonValidation,
    uploadPythonScraper
);

// Start scraper
router.post('/:id/start', 
    auth, 
    idValidation,
    startScraper
);

// Delete scraper
router.delete('/:id', 
    auth, 
    idValidation,
    deleteScraper
);

// Get scraper data from scraper_data folder
router.get('/:id/data', 
    auth, 
    idValidation,
    getScraperData
);

// Get scraper products
router.get('/:id/products', 
    auth, 
    idValidation,
    getScraperProducts
);

module.exports = router;