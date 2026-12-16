# MapMyMoney

### Intelligent Budget-Aware Location-Based Local Activity and Spend Verification System

MapMyMoney is a full-stack web application that combines personal expense management, interactive location-based mapping, budget tracking, and AI-powered local activity recommendations.

The system helps users manage their expenses, visualize spending locations, monitor their budgets, and discover local activities and venues based on their available budget.

## Features

### 1. Expense Management
- Add, edit, and delete expense records.
- Record expense amounts, categories, dates, and descriptions.
- Associate expenses with locations and geographic coordinates.
- Search, filter, and organize expense records.

### 2. Interactive Map
- Interactive maps powered by Leaflet.
- Display locations and expense markers.
- Capture the user's current location using browser geolocation.
- Select locations using geographic coordinates.
- Explore mapped locations and recommendations.

### 3. Budget and Expense Tracker
- Configure an overall spending budget.
- Monitor expenses and remaining budget.
- Track spending across expense categories.
- View spending summaries and budget utilization.
- Support multiple currencies.

### 4. AI-Powered Budget Recommendations
- Generate local activity and venue suggestions using Google Gemini.
- Search using geographic coordinates or text-based locations.
- Select activity categories.
- Configure budgets and search radius.
- Classify recommendations according to estimated affordability.
- View recommendation details and estimated costs.

### 5. Backend API and Security
- REST API using Express.js.
- Request and environment validation using Zod.
- HTTP security headers using Helmet.
- CORS configuration.
- API rate limiting.
- Configurable HTTP request timeouts.
- Centralized error handling.

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React 19 |
| Programming Language | TypeScript |
| Frontend Build Tool | Vite |
| Mapping | Leaflet |
| Backend Runtime | Node.js |
| Backend Framework | Express 5 |
| AI Integration | Google Gemini API |
| Geocoding | OpenStreetMap Nominatim |
| HTTP Client | Axios |
| Validation | Zod |
| Security | Helmet, CORS, Express Rate Limit |
| Local Data Storage | Browser localStorage |
| Testing | Node.js Test Runner, Supertest |

## System Architecture

MapMyMoney follows a frontend-backend architecture.

```text
                 USER
                   |
                   v
           REACT FRONTEND
             (React + Vite)
                   |
       +-----------+-----------+
       |           |           |
       v           v           v
    EXPENSES      MAP        TRACKER
                   |
                   v
       AI BUDGET RECOMMENDATIONS
                   |
                   v
            EXPRESS API
              (Node.js)
                   |
          +--------+--------+
          |                 |
          v                 v
       GEMINI API       GEOCODING
          |                 |
          +--------+--------+
                   |
                   v
           BUDGET ANALYSIS
                   |
                   v
          RECOMMENDATION
                RESULTS
                   |
                   v
            REACT FRONTEND
```

## Budget Classification

Recommendations are organized according to estimated activity cost relative to the user's available budget.

| Classification | Budget Consumption |
|---|---|
| Budget Friendly | Up to 40% |
| Fully Covered | 40%–75% |
| Splurge | 75%–100% |

Recommendations exceeding the available budget are filtered out.

## Project Structure

```text
MapMyMoney/
│
├── client/
│   ├── src/
│   │   ├── components/
│   │   ├── config/
│   │   ├── context/
│   │   ├── services/
│   │   ├── types/
│   │   └── utils/
│   ├── .env.example
│   ├── package.json
│   └── vite.config.ts
│
├── src/
│   ├── config/
│   ├── controllers/
│   ├── middlewares/
│   ├── routes/
│   └── services/
│
├── tests/
│
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
├── server.js
└── README.md
```

## Installation and Setup

### Prerequisites
- Node.js 18 or higher.
- npm.
- Google Gemini API key.
- Modern web browser.

### 1. Clone the repository

```bash
git clone https://github.com/jamproductionai-tech/MapMyMoney.git
cd MapMyMoney
```

### 2. Install backend dependencies

```bash
npm install
```

### 3. Install frontend dependencies

```bash
npm install --prefix client
```

### 4. Configure backend environment

Copy the environment template:

```powershell
Copy-Item .env.example .env
```

Configure the following variables in the root `.env` file:

```env
PORT=3000
NODE_ENV=development

PLACES_PROVIDER=gemini
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
GEMINI_MODEL=gemini-3.5-flash-lite

DEFAULT_SEARCH_RADIUS_METERS=5000
REQUEST_TIMEOUT_MS=25000

CORS_ORIGIN=*
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100
```

Obtain your Gemini API key from:

https://aistudio.google.com/apikey

Never commit your actual `.env` file or expose API keys publicly.

### 5. Configure frontend environment

Copy the frontend template:

```powershell
Copy-Item client/.env.example client/.env
```

The frontend environment requires:

```env
VITE_LEAFLET_TILE_URL=https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}

VITE_LEAFLET_ATTRIBUTION=Tiles &copy; Esri &mdash; Source: Esri, TomTom, Garmin, FAO, NOAA, USGS

VITE_DEFAULT_LAT=12.9352
VITE_DEFAULT_LNG=77.6245
VITE_DEFAULT_ZOOM=14

VITE_API_BASE_URL=
```

The default map viewport is configured around Bengaluru. The map coordinates and zoom can be adjusted through the environment configuration.

## Running the Application

Start the backend and frontend in two separate terminals.

### Terminal 1 – Backend

```bash
npm run dev
```

Backend:

http://localhost:3000

Health endpoint:

http://localhost:3000/health

### Terminal 2 – Frontend

```bash
cd client
npm run dev
```

Frontend:

http://localhost:5173

Open the frontend address in your browser.

## Testing

### Backend tests

```bash
npm test
```

### Frontend type checking

```bash
npm run typecheck --prefix client
```

### Frontend production build

```bash
npm run build --prefix client
```

The production frontend build is generated inside `client/dist`.

To start the production application after building:

```bash
npm start
```

## API Usage

### Health Check

`GET /health`

Returns backend service health information and the active recommendation provider.

### Budget Recommendations

`POST /api/v1/recommendations`

Example request:

```json
{
  "budget": 1500,
  "currency": "INR",
  "latitude": 12.9352,
  "longitude": 77.6245,
  "radius": 5000,
  "category": "food",
  "limit": 20
}
```

A text-based location can also be supplied instead of latitude and longitude.

Supported categories:

- all
- food
- entertainment
- adventure
- culture
- shopping
- nightlife

The API returns venue recommendations and estimated affordability information.

## Data Storage and Limitations

- Expense and budget information is stored in browser localStorage.
- Local browser data is not automatically synchronized between devices.
- The current application does not use a centralized expense database.
- Location functionality depends on browser permissions and external geocoding and mapping services.
- Gemini-generated venue information and price estimates are estimates and should be independently verified before making spending decisions.

## Future Enhancements

- Cloud-based expense synchronization.
- User authentication and individual accounts.
- Receipt upload and expense verification.
- Advanced spending analytics and reports.
- Improved recommendation accuracy.
- Enhanced historical expense tracking.
- Production deployment and mobile support.

## Project Information

**Project:** MapMyMoney

**Project Title:** Intelligent Budget-Aware Location-Based Local Activity and Spend Verification System

**Institution:** KS School of Engineering and Management

**Department:** Computer Science and Business Systems (CSBS)

**Academic Year:** 2026–2027

## GitHub Repository

https://github.com/jamproductionai-tech/MapMyMoney
