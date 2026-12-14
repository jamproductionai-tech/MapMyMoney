const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const { config } = require('./config/env');
const { createRecommendationRouter } = require('./routes/recommendationRoutes');
const { RateLimitError, notFoundHandler, errorHandler } = require('./middlewares/errorHandler');

function createApp({ controllerDeps, runtimeConfig = config } = {}) {
  const app = express();
  const clientDistDir = path.resolve(__dirname, '..', 'client', 'dist');
  const clientIndexFile = path.join(clientDistDir, 'index.html');
  const hasBuiltClient = fs.existsSync(clientIndexFile);

  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    })
  );
  app.use(
    cors({
      origin: runtimeConfig.corsOrigin === '*' ? '*' : runtimeConfig.corsOrigin.split(',').map((o) => o.trim()),
    })
  );

  if (!runtimeConfig.isTest) {
    app.use(morgan(runtimeConfig.isProduction ? 'combined' : 'dev'));
  }

  app.use(express.json({ limit: '100kb' }));

  const apiLimiter = rateLimit({
    windowMs: runtimeConfig.rateLimitWindowMs,
    max: runtimeConfig.rateLimitMaxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res, next) => {
      next(new RateLimitError('Too many requests from this IP. Please try again later.'));
    },
  });

  app.get('/health', (req, res) => {
    res.status(200).json({
      success: true,
      service: 'map-my-money',
      status: 'ok',
      provider: runtimeConfig.placesProvider,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/v1', apiLimiter, createRecommendationRouter(controllerDeps));

  if (hasBuiltClient && !runtimeConfig.isTest) {
    app.use(express.static(clientDistDir));
    app.get(/^(?!\/api(?:\/|$)|\/health(?:\/|$)).*/, (req, res) => {
      res.sendFile(clientIndexFile);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();

module.exports = {
  app,
  createApp,
};
