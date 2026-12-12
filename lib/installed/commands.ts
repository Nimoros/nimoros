export const installedCommands = new Set(["scan", "verify", "approve", "restore", "roots", "pair", "sync", "disconnect", "device-status"]);
export const installedHelp = `
  npm run nimoros -- roots
  npm run nimoros -- scan [--path directory] [--global] [--policy file.json] [--json] [--out inventory.json]
  npm run nimoros -- verify [--path directory] [--global] [--json] [--watch]
  npm run nimoros -- approve --path skill [--policy file.json] [--digest sha256 --confirm] [--from-report report-id]
  npm run nimoros -- restore --path skill [--confirm] [--recover]
  npm run nimoros -- pair --url workspace-origin --code single-use-code
  npm run nimoros -- sync --file inventory.json [--confirm]
  npm run nimoros -- device-status
  npm run nimoros -- disconnect

scan defaults to project skill roots. --global also checks documented personal roots.
Repeat --path to authorize dedicated directories; explicit paths override discovery.
approve without --confirm prints local evidence and a digest to review.
verify exits 4 for modified/missing content and 5 for missing approval.
Partial checks or coverage exit 3, errors exit 1. --watch emits updated results until Ctrl+C.
`;
