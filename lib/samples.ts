export const marketReaderSample = {
  id: "market-reader",
  name: "Market Reader",
  description: "Compare the credential destinations observed in v1 and v1.1.",
  reportId: "sample-market-reader-v11",
  telemetryFindingId: "access-0b60190d064d1eff9b31254c-1",
} as const;

export const marketReaderReportPath = `/app/reports/${marketReaderSample.reportId}`;
export const marketReaderComparisonPath = `/app/compare/${marketReaderSample.reportId}`;

export const sampleCatalog = [
  marketReaderSample,
  { id: "dynamic-connector", name: "Dynamic Connector", description: "Trace a request whose destination is supplied at runtime.", reportId: "sample-dynamic-connector" },
  { id: "wallet-review", name: "Wallet Review", description: "Review a declared transaction operation against a policy that denies it.", reportId: "sample-wallet-review" },
] as const;
