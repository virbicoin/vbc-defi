// VBC today, and VBC from Miche (block 6,300,000), where Petersburg and Istanbul activate.
export const FORKS = ["constantinople", "istanbul"];

// The VBC an account gained from a transaction it sent, with the gas it paid added back. changeEtherBalance
// cannot add the gas back on these pre-London chains: their receipts carry no effective gas price.
export async function gained(ethers, account, send) {
  const before = await ethers.provider.getBalance(account);
  const tx = await send();
  const receipt = await tx.wait();
  return (await ethers.provider.getBalance(account)) - before + receipt.gasUsed * tx.gasPrice;
}

// The message a call or a transaction fails with, or "" when it succeeds.
export const failure = (promise) => promise.then(() => "", (error) => error.shortMessage ?? error.message);
