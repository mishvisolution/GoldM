# GoldM desktop

Angular window that sits above Chrome, marks a price and a candlestick area, and logs movement through the GoldM API.

```bash
npm start
```

`npm start` calls the API at http://localhost:5080. Sign in with the 4-digit PIN stored for the admin user.

The installable app is `release/GoldM-Setup.exe`, built with `npm run dist`. That exe calls https://goldmapi.mishvisolution.com. Set `GOLDM_API` before launch to point it at another API.
