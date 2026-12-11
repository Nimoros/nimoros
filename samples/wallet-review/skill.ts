interface ExampleWallet {
  sendTransaction(transaction: unknown): Promise<string>;
}

export function submit(wallet: ExampleWallet, transaction: unknown) {
  return wallet.sendTransaction(transaction);
}
