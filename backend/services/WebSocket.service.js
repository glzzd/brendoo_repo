const socketIo = require('socket.io');
const jwt = require('jsonwebtoken');
const User = require('../models/User.model');

class WebSocketService {
    constructor() {
        this.io = null;
        this.connectedUsers = new Map(); // userId -> socket mapping
        this.scraperRooms = new Map(); // scraperId -> Set of socketIds
    }

    initialize(server) {
        this.io = socketIo(server, {
            cors: {
                origin: process.env.CLIENT_URL || "http://localhost:3000",
                methods: ["GET", "POST"],
                credentials: true
            },
            transports: ['websocket', 'polling']
        });

        // Authentication middleware
        this.io.use(async (socket, next) => {
            try {
                const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.split(' ')[1];
                
                if (!token) {
                    return next(new Error('Authentication token required'));
                }

                const decoded = jwt.verify(token, process.env.JWT_SECRET);
                const user = await User.findById(decoded.id).select('-password');
                
                if (!user) {
                    return next(new Error('User not found'));
                }

                socket.userId = user._id.toString();
                socket.user = user;
                next();
            } catch (error) {
                next(new Error('Invalid authentication token'));
            }
        });

        this.setupEventHandlers();
        console.log('WebSocket service initialized');
    }

    setupEventHandlers() {
        this.io.on('connection', (socket) => {
            console.log(`User ${socket.user.email} connected: ${socket.id}`);
            
            // Store user connection
            this.connectedUsers.set(socket.userId, socket);

            // Handle joining scraper rooms for real-time updates
            socket.on('join_scraper_room', (scraperId) => {
                console.log(`User ${socket.user.email} requesting to join scraper room: ${scraperId}`);
                this.joinScraperRoom(socket, scraperId);
            });

            socket.on('leave_scraper_room', (scraperId) => {
                this.leaveScraperRoom(socket, scraperId);
            });

            // Handle joining store room for store-wide updates
            socket.on('join_store_room', (storeId) => {
                socket.join(`store_${storeId}`);
                console.log(`User ${socket.user.email} joined store room: ${storeId}`);
            });

            socket.on('leave_store_room', (storeId) => {
                socket.leave(`store_${storeId}`);
                console.log(`User ${socket.user.email} left store room: ${storeId}`);
            });

            // Handle scraper control commands
            socket.on('start_scraper', (data) => {
                this.handleScraperCommand(socket, 'start', data);
            });

            socket.on('stop_scraper', (data) => {
                this.handleScraperCommand(socket, 'stop', data);
            });



            socket.on('resume_scraper', (data) => {
                this.handleScraperCommand(socket, 'resume', data);
            });

            // Handle disconnect
            socket.on('disconnect', () => {
                console.log(`User ${socket.user.email} disconnected: ${socket.id}`);
                this.connectedUsers.delete(socket.userId);
                
                // Clean up scraper rooms
                this.scraperRooms.forEach((socketIds, scraperId) => {
                    socketIds.delete(socket.id);
                    if (socketIds.size === 0) {
                        this.scraperRooms.delete(scraperId);
                    }
                });
            });

            // Send initial connection success
            socket.emit('connected', {
                message: 'Connected to scraper service',
                userId: socket.userId,
                timestamp: new Date().toISOString()
            });
        });
    }

    joinScraperRoom(socket, scraperId) {
        const roomName = `scraper_${scraperId}`;
        console.log(`Joining socket ${socket.id} to room: ${roomName}`);
        socket.join(roomName);
        
        // Track users in scraper room
        if (!this.scraperRooms.has(scraperId)) {
            this.scraperRooms.set(scraperId, new Set());
            console.log(`Created new scraper room set for: ${scraperId}`);
        }
        this.scraperRooms.get(scraperId).add(socket.id);
        
        console.log(`User ${socket.user.email} joined scraper room: ${scraperId}`);
        console.log(`Room ${roomName} now has ${this.scraperRooms.get(scraperId).size} members`);
        
        // Emit confirmation
        socket.emit('joined_scraper_room', { scraperId, roomName });
    }

    leaveScraperRoom(socket, scraperId) {
        const roomName = `scraper_${scraperId}`;
        socket.leave(roomName);
        
        if (this.scraperRooms.has(scraperId)) {
            this.scraperRooms.get(scraperId).delete(socket.id);
            if (this.scraperRooms.get(scraperId).size === 0) {
                this.scraperRooms.delete(scraperId);
            }
        }
        
        console.log(`User ${socket.user.email} left scraper room: ${scraperId}`);
    }

    handleScraperCommand(socket, command, data) {
        // Emit command to scraper room for other clients to see
        const { scraperId } = data;
        socket.to(`scraper_${scraperId}`).emit('scraper_command', {
            command,
            scraperId,
            userId: socket.userId,
            userEmail: socket.user.email,
            timestamp: new Date().toISOString(),
            ...data
        });
    }

    // Methods to emit scraper updates
    emitScraperUpdate(scraperId, updateData) {
        if (!this.io) return;
        
        this.io.to(`scraper_${scraperId}`).emit('scraper_update', {
            scraperId,
            timestamp: new Date().toISOString(),
            ...updateData
        });
    }

    emitScraperProgress(scraperId, progressData) {
        if (!this.io) return;
        
        this.io.to(`scraper_${scraperId}`).emit('scraper_progress', {
            scraperId,
            timestamp: new Date().toISOString(),
            ...progressData
        });
    }

    emitScraperStatus(scraperId, status, data = {}) {
        if (!this.io) return;
        
        console.log(`Emitting scraper_status to room scraper_${scraperId}:`, { scraperId, status, ...data });
        this.io.to(`scraper_${scraperId}`).emit('scraper_status', {
            scraperId,
            status,
            timestamp: new Date().toISOString(),
            ...data
        });
    }

    emitScraperError(scraperId, error) {
        if (!this.io) return;
        
        this.io.to(`scraper_${scraperId}`).emit('scraper_error', {
            scraperId,
            error: {
                message: error.message,
                type: error.name || 'ScraperError',
                timestamp: new Date().toISOString()
            }
        });
    }

    emitScraperLog(scraperId, logData) {
        if (!this.io) return;
        
        this.io.to(`scraper_${scraperId}`).emit('scraper_log', {
            scraperId,
            timestamp: new Date().toISOString(),
            ...logData
        });
    }

    // Store-wide notifications
    emitStoreNotification(storeId, notification) {
        if (!this.io) return;
        
        this.io.to(`store_${storeId}`).emit('store_notification', {
            storeId,
            timestamp: new Date().toISOString(),
            ...notification
        });
    }

    // User-specific notifications
    emitUserNotification(userId, notification) {
        if (!this.io) return;
        
        const socket = this.connectedUsers.get(userId);
        if (socket) {
            socket.emit('user_notification', {
                userId,
                timestamp: new Date().toISOString(),
                ...notification
            });
        }
    }

    // Broadcast to all connected users
    broadcast(event, data) {
        if (!this.io) return;
        
        this.io.emit(event, {
            timestamp: new Date().toISOString(),
            ...data
        });
    }

    // Get connection statistics
    getStats() {
        return {
            connectedUsers: this.connectedUsers.size,
            activeScraperRooms: this.scraperRooms.size,
            totalConnections: this.io ? this.io.engine.clientsCount : 0
        };
    }

    // Check if user is connected
    isUserConnected(userId) {
        return this.connectedUsers.has(userId);
    }

    // Get connected users for a scraper
    getScraperRoomUsers(scraperId) {
        const socketIds = this.scraperRooms.get(scraperId);
        if (!socketIds) return [];
        
        const users = [];
        for (const [userId, socket] of this.connectedUsers.entries()) {
            if (socketIds.has(socket.id)) {
                users.push({
                    userId,
                    email: socket.user.email,
                    connectedAt: socket.handshake.time
                });
            }
        }
        return users;
    }
}

// Export singleton instance
module.exports = new WebSocketService();