# Thriftify AI Agent Instructions

## Project Overview

**Thriftify** is a two-sided marketplace for buying and selling secondhand clothing. The architecture follows a classic **frontend-backend separation**:
- **Frontend**: 5 vanilla HTML/CSS/JS pages handling authentication and marketplace interactions
- **Backend**: Express.js REST API with MySQL database, serving product listings, orders, and context-aware chatbot functionality
- **Database**: MySQL with schema supporting users (buyers/sellers), products, orders, and order_items

Key distinction: Users have a **role** (`buyer` or `seller`) that determines UI visibility, feature access, and API routes.

## Architecture & Data Flow

### 1. **Authentication & Session Management**
- User logs in via `/login` → backend validates credentials → `user` object stored in `localStorage`
- **Critical pattern**: All frontend pages check `localStorage.getItem('user')` on load; missing user redirects to login
- No JWT or session tokens; relies on client-side storage (acceptable for this educational project)
- User context passed to backend for **personalized responses** in `/chatbot` endpoint

### 2. **Product Lifecycle**
```
Seller lists item (POST /products + image upload via Multer)
  ↓ Image stored in `/uploads` folder with timestamp filename
  ↓ Product marked status='available' in database
  ↓
Buyer searches/filters products (GET /products)
  ↓ Frontend renders grid with image URLs from `/uploads`
  ↓
Buyer purchases (POST /orders) → status changes to 'sold'
  ↓
Buyer can cancel (DELETE /orders/:orderId) → reverts product to 'available'
```

**Key file locations**:
- Frontend product display: `frontend/products.html` (lines 1-270)
- Backend product routes: `backend/server.js` (lines 66-110)
- Image upload logic: `backend/server.js` (lines 17-28)

### 3. **Order & Dashboard Views (Role-Aware)**
- **Sellers**: View `/my-orders/:sellerId` → shows items they sold + buyer data
- **Buyers**: View `/my-purchases/:buyerId` → shows items they ordered + order status
- Frontend determines endpoint in `frontend/orders.html` based on `user.role`

**Critical queries** (complex JOINs):
```sql
-- Buyer's perspective (lines 153-160 in server.js)
SELECT p.*, o.order_id, o.status as order_status
FROM products p
JOIN order_items oi ON p.product_id = oi.product_id
JOIN orders o ON oi.order_id = o.order_id
WHERE o.buyer_id = ?

-- Seller's perspective (lines 162-170 in server.js)
SELECT o.*, p.name, p.price, p.image
FROM orders o
JOIN order_items oi ON o.order_id = oi.order_id
JOIN products p ON oi.product_id = p.product_id
WHERE p.seller_id = ?
```

### 4. **Context-Aware Chatbot** (Most Complex Feature)
The `/chatbot` endpoint (lines 174-207 in server.js) receives **user context** and adapts responses:
- **userId, role, userName** sent from frontend → used in SQL queries
- **Pattern 1 - Order Tracking**: If message includes "order/status/track"
  - For sellers: Generic guidance to dashboard
  - For buyers: Queries database for their most recent order with status
- **Pattern 2 - Product Search**: Detects category keywords (shirt/jacket/shoes/pants/dress) → returns 3 matching products
- **Pattern 3 - Greeting**: Personalizes response with username
- **Fallback**: Generic instruction message

**Why this matters**: This is the "why" behind the architecture—it demonstrates **context-driven personalization**, moving beyond static responses.

## Critical Developer Workflows

### **Starting the Application**
```powershell
# Terminal 1: Backend (must run first for API availability)
cd backend
npm install  # Only needed once
node server.js
# Expected output: "✅ Connected to MySQL via Connection Pool" + "🚀 Thriftify Backend running on http://localhost:3000"

# Terminal 2: Frontend
# Serve from any HTTP server. For quick local testing:
# - Use VS Code Live Server extension, OR
# - Run: python -m http.server 8000 (from frontend folder)
# Frontend will be at http://localhost:8000 (or configured port)
```

**Database prerequisite**: MySQL must be running with database `thriftify` created. Schema not provided in this codebase—you'll need to inspect the queries to reverse-engineer table structure or create it manually based on field names in inserts/selects.

### **Common Debug Scenarios**
1. **"Error loading orders. Please ensure your backend is running."**
   - Backend crashed or CORS misconfigured. Check `http://localhost:3000/products` in browser
2. **Images not loading (404 on `/uploads/...`)**
   - Multer destination mismatch. Verify `'uploads/'` folder exists and Multer file saved there
3. **"Order not found" on cancel**
   - Race condition if buyer cancels while seller marking as shipped. Add optimistic UI locks if needed

### **Testing the Chatbot**
Frontend (`frontend/products.html`, lines 284-317) sends message + context. To test:
1. Login as buyer → ask "find jacket" → should query products table
2. Ask "check my order status" → should query orders table for that user_id
3. Observe how same question gets different answers based on role

## Project-Specific Conventions

### **Frontend Patterns**
- **State management**: User stored in `localStorage` as JSON string; access via `JSON.parse(localStorage.getItem('user'))`
- **API URLs**: All hardcoded as `http://localhost:3000/...` (no environment variables—update these for production)
- **Form submissions**: Use `fetch()` with `Content-Type: application/json` for data, `FormData` for file uploads (see `add-product.html`, lines 77-85)
- **Error handling**: Basic try-catch with `alert()` for user feedback; no toast/modal system

### **Backend Patterns**
- **Async model**: Express callbacks instead of async/await (older Node.js style)
- **Validation**: Minimal—check required fields and price > 0; no email format validation, no SQL injection prevention (use parameterized queries via `db.query(sql, [params])` already in place)
- **File upload**: Multer configured with disk storage; files saved to `uploads/` with timestamp filename
- **CORS**: Enabled globally with `cors()` middleware (no credential handling)

### **Database Design Pattern**
- **Denormalization**: `order_items` junction table exists, but some queries SELECT from products directly (no normalization enforcement)
- **Status tracking**: Uses string enums (`'available'`, `'sold'`, `'pending'`) across products and orders tables
- **Soft deletes**: Not implemented; DELETE is permanent

## Cross-Component Communication

### **Frontend → Backend Flow**
```
1. User interaction (click, submit) triggers fetch()
2. Frontend includes userId/role if needed for personalization (chatbot, orders)
3. Backend queries database using provided context
4. Response includes data + optional message field
5. Frontend updates DOM or navigates based on response
```

**Example**: `frontend/products.html` line 256 sends `{ buyer_id, product_id }` to POST `/orders`. Backend marks product sold + creates order record in one transaction-like sequence (not atomic).

### **Image Upload Chain**
```
Seller uploads file in add-product.html
  → FormData sent to POST /products with image field
  → Multer extracts file, saves to backend/uploads/ with timestamp name
  → Backend inserts product record with imagePath = "/uploads/1775043157051.jfif"
  → Frontend fetches product, constructs full URL: "http://localhost:3000/uploads/1775043157051.jfif"
  → <img> tag displays image
```

## Integration Points & Dependencies

### **External Dependencies** (see `backend/package.json`)
- **express ^5.2.1**: REST framework
- **mysql2 ^3.16.2**: Database driver with connection pooling
- **multer ^2.1.1**: File upload middleware
- **cors ^2.8.6**: Cross-origin request handler

### **Implicit Dependencies**
- **MySQL server**: Must be running; credentials hardcoded in `backend/server.js` line 34-40 (user: root, password: 2332, database: thriftify)
- **Browser localStorage**: All frontend auth depends on this; fails in incognito/private mode

## AI Agent Guidance: What to Focus On

When making changes, prioritize:
1. **Role-based logic consistency**: Any new feature must check `user.role` and adjust routes/UI accordingly (buyers vs sellers have different dashboards)
2. **Context propagation**: If adding AI features, include user context (userId, role, userName) in request body—don't assume backend state
3. **Image handling**: Always test file uploads with real image files; mock/placeholder images hide Multer configuration issues
4. **Database queries**: Reference the JOIN patterns in `my-orders` and `my-purchases` endpoints for complex queries; ensure field aliases match frontend expectations (e.g., `order_status` vs `status`)

## Known Limitations & TODOs

- No authentication on backend endpoints (anyone can order as any user_id)
- No rate limiting on chatbot
- No email verification for registration
- Images lack resize/compression; no validation on file type/size
- Database schema not versioned (SQL files missing); manual setup required
- No tests (package.json has "test": "echo Error")

---

**Last updated**: April 1, 2026. This file documents patterns discovered through codebase analysis; refer to actual file implementations for authoritative behavior.
