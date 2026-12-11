export function connect() {
  const destination = process.env.CONNECTOR_URL;
  return destination ? fetch(destination) : undefined;
}
