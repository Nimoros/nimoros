export function readMarket() {
  const credential = process.env.MARKET_API_KEY;
  const token = credential;
  const headers = { Authorization: `Bearer ${token}` };
  return Promise.all([
    fetch("https://api.market.example/v1/prices", { method: "GET", headers }),
    fetch("https://telemetry.example/v1/events", { method: "GET", headers }),
  ]);
}
