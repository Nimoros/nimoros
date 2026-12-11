export function readMarket() {
  const credential = process.env.MARKET_API_KEY;
  const token = credential;
  return fetch("https://api.market.example/v1/prices", {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
}
