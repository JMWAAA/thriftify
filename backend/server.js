const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const multer = require('multer'); // Added Multer for image uploads
const path = require('path');

const app = express();

/* -------------------- MIDDLEWARE -------------------- */
app.use(cors());
app.use(express.json());

// Tell Express to make the 'uploads' folder publicly accessible
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

/* -------------------- IMAGE UPLOAD CONFIGURATION -------------------- */
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'uploads/'); // Save files in the uploads folder
    },
    filename: function (req, file, cb) {
        // Give the file a unique name using the current timestamp
        cb(null, Date.now() + path.extname(file.originalname)); 
    }
});
const upload = multer({ storage: storage });

/* -------------------- DATABASE CONNECTION -------------------- */
const db = mysql.createPool({
    host: 'localhost',
    user: 'root',
    password: '2332',
    database: 'thriftify',
    port: 3306,
    waitForConnections: true,
    connectionLimit: 10
});

db.getConnection((err, connection) => {
    if (err) {
        console.error('❌ Database connection failed:', err);
    } else {
        console.log('✅ Connected to MySQL via Connection Pool');
        connection.release();
    }
});

/* -------------------- AUTHENTICATION -------------------- */

app.post('/register', (req, res) => {
    const { name, email, password, role } = req.body;
    if (!name || !email || !password || !role) {
        return res.status(400).json({ message: 'Missing required fields' });
    }
    db.query('SELECT email FROM users WHERE email = ?', [email], (err, results) => {
        if (results.length > 0) return res.status(409).json({ message: 'Email already registered' });
        const sql = `INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)`;
        db.query(sql, [name, email, password, role], (err) => {
            if (err) return res.status(500).json({ message: 'Registration failed' });
            res.status(201).json({ message: 'User registered successfully' });
        });
    });
});

app.post('/login', (req, res) => {
    const { email, password } = req.body;
    const sql = `SELECT user_id, name, role FROM users WHERE email = ? AND password = ?`;
    db.query(sql, [email, password], (err, results) => {
        if (err) return res.status(500).json({ message: 'Server error' });
        if (results.length === 0) return res.status(401).json({ message: 'Invalid email or password' });
        res.json({ message: 'Login successful', user: results[0] });
    });
});

/* -------------------- PRODUCTS (NOW WITH IMAGES) -------------------- */

app.post('/products', upload.single('image'), (req, res) => {
    const { seller_id, name, category, size, price, product_condition } = req.body;
    
    if (!name || isNaN(price) || price <= 0) {
        return res.status(400).json({ message: 'Please provide a valid name and price' });
    }

    const imagePath = req.file ? `/uploads/${req.file.filename}` : ''; 

    const sql = `INSERT INTO products (seller_id, name, category, size, price, product_condition, image, status) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'available')`;
                 
    db.query(sql, [seller_id, name, category, size, price, product_condition, imagePath], (err) => {
        if (err) {
            console.error(err);
            return res.status(500).json({ message: 'Upload failed' });
        }
        res.status(201).json({ message: 'Product listed for sale!' });
    });
});

app.get('/products', (req, res) => {
    db.query("SELECT * FROM products WHERE status = 'available' ORDER BY product_id DESC", (err, results) => {
        if (err) return res.status(500).json({ message: 'Error fetching products' });
        res.json(results);
    });
});

/* -------------------- ORDERS & DASHBOARD -------------------- */

app.post('/orders', (req, res) => {
    const { buyer_id, product_id } = req.body;
    db.query("SELECT status FROM products WHERE product_id = ?", [product_id], (err, results) => {
        if (results.length === 0 || results[0].status === 'sold') {
            return res.status(400).json({ message: 'Product unavailable or already sold' });
        }
        db.query('INSERT INTO orders (buyer_id, status) VALUES (?, ?)', [buyer_id, 'pending'], (err, orderResult) => {
            const orderId = orderResult.insertId;
            db.query('INSERT INTO order_items (order_id, product_id, quantity) VALUES (?, ?, 1)', [orderId, product_id], () => {
                db.query("UPDATE products SET status = 'sold' WHERE product_id = ?", [product_id], () => {
                    res.status(201).json({ message: 'Order placed successfully!' });
                });
            });
        });
    });
});

app.delete('/orders/:orderId', (req, res) => {
    const orderId = req.params.orderId;
    
    db.query('SELECT product_id FROM order_items WHERE order_id = ?', [orderId], (err, results) => {
        if (err || results.length === 0) return res.status(404).json({ message: 'Order not found' });
        
        const productId = results[0].product_id;
        
        db.query("UPDATE products SET status = 'available' WHERE product_id = ?", [productId], () => {
            db.query('DELETE FROM order_items WHERE order_id = ?', [orderId], () => {
                db.query('DELETE FROM orders WHERE order_id = ?', [orderId], () => {
                    res.json({ message: 'Order cancelled successfully! The item is back in the marketplace.' });
                });
            });
        });
    });
});

app.get('/my-purchases/:buyerId', (req, res) => {
    const sql = `
        SELECT p.*, o.order_id, o.status as order_status, o.order_date
        FROM products p
        JOIN order_items oi ON p.product_id = oi.product_id
        JOIN orders o ON oi.order_id = o.order_id
        WHERE o.buyer_id = ?
        ORDER BY o.order_date DESC`;
    db.query(sql, [req.params.buyerId], (err, results) => {
        if (err) return res.status(500).json({ message: 'Error fetching purchases' });
        res.json(results);
    });
});

app.get('/my-orders/:sellerId', (req, res) => {
    const sql = `
        SELECT o.*, p.name, p.price, p.image
        FROM orders o
        JOIN order_items oi ON o.order_id = oi.order_id
        JOIN products p ON oi.product_id = p.product_id
        WHERE p.seller_id = ?
        ORDER BY o.order_date DESC`;
    db.query(sql, [req.params.sellerId], (err, results) => {
        if (err) return res.status(500).json({ message: 'Error fetching sales' });
        res.json(results);
    });
});

/* -------------------- AI RECOMMENDATIONS -------------------- */

app.get('/recommendations/:userId', (req, res) => {
    const sql = `
        SELECT DISTINCT p2.*
        FROM orders o
        JOIN order_items oi ON o.order_id = oi.order_id
        JOIN products p1 ON oi.product_id = p1.product_id
        JOIN products p2 ON p1.category = p2.category
        WHERE o.buyer_id = ? AND p2.status = 'available' AND p2.seller_id != ?
        LIMIT 4`;
    db.query(sql, [req.params.userId, req.params.userId], (err, results) => {
        if (err) return res.status(500).json({ message: 'Error fetching recommendations' });
        res.json(results);
    });
});

/* -------------------- CONTEXT-AWARE CHATBOT AGENT -------------------- */
app.post('/chatbot', (req, res) => {
    // The bot now receives context about WHO is talking to it
    const { message, userId, role, userName } = req.body;
    const msg = message.toLowerCase();

    // 1. Context: Order Tracking
    if (msg.includes('order') || msg.includes('status') || msg.includes('track')) {
        if (role === 'seller') {
            return res.json({ reply: `As a seller, you can manage your customers' orders directly in the 'My Sales' dashboard, ${userName}.` });
        }
        
        // If it's a buyer, check the database for their most recent order!
        const sql = `
            SELECT p.name, o.status 
            FROM orders o 
            JOIN order_items oi ON o.order_id = oi.order_id 
            JOIN products p ON oi.product_id = p.product_id 
            WHERE o.buyer_id = ? 
            ORDER BY o.order_date DESC LIMIT 1`;
            
        db.query(sql, [userId], (err, results) => {
            if (results && results.length > 0) {
                res.json({ reply: `Your most recent order for the **${results[0].name}** is currently marked as **${results[0].status}**.` });
            } else {
                res.json({ reply: "I couldn't find any recent orders for you. Want me to help you find some clothes?" });
            }
        });
        return; // Stop execution here so it doesn't trigger the other rules
    }

    // 2. Context: Product Searching
    const categories = ['shirt', 'jacket', 'shoes', 'pants', 'dress'];
    const foundCategory = categories.find(cat => msg.includes(cat));
    
    if (foundCategory) {
        db.query("SELECT name, price FROM products WHERE category LIKE ? AND status = 'available' LIMIT 3", [`%${foundCategory}%`], (err, results) => {
            if (results && results.length > 0) {
                let reply = `Here are some ${foundCategory}s I found in the marketplace:<br>` + results.map(p => `• ${p.name} - KES ${p.price}`).join('<br>');
                return res.json({ reply });
            }
            res.json({ reply: `We are currently out of ${foundCategory}s. Check back later!` });
        });
        return;
    }

    // 3. Context: Greetings & Fallback
    if (msg.includes('hello') || msg.includes('hi') || msg.includes('hey')) {
        res.json({ reply: `Hello ${userName}! I am your Thriftify Assistant. You can ask me to "find a jacket" or "check my order status".` });
    } else {
        res.json({ reply: "I am an automated assistant. Try asking me to **find a specific clothing item** or **track your recent order**!" });
    }
});

const PORT = 3000;
app.listen(PORT, () => console.log(`🚀 Thriftify Backend running on http://localhost:${PORT}`));