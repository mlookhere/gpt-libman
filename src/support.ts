export const SUPPORT_CONFIG = Object.freeze({
  stripe: {
    defaultAmount: "10",
    customDefaultAmount: 10,
    customMinAmount: 1,
    customMaxAmount: 1000,
    checkoutEndpoint: "https://gptlm-stripe-relay.vercel.app/api/checkout",
    oneTimeEndpoint: "https://gptlm-stripe-relay.vercel.app/api/one-time",
    links: {
      "5": "https://buy.stripe.com/bJebJ2f5WcGe2F23DC8bS00",
      "10": "https://buy.stripe.com/14A4gA4ri35EfrOfmk8bS01",
      "20": "https://buy.stripe.com/9B600kaPG7lU1AY3DC8bS02"
    }
  },
  crypto: {
    defaultCurrency: "btc",
    wallets: {
      btc: {
        label: "BTC",
        network: "Bitcoin",
        address: "bc1qn5g70p2c58lweh3k0wx42wrveqr0ng2ac5pkp8"
      },
      eth: {
        label: "ETH",
        network: "Ethereum",
        address: "0x00e61DE985314C6eA2d24678ad07BE9852Bd7e96"
      },
      sol: {
        label: "SOL",
        network: "Solana",
        address: "6ShyaPU7zZhZLzpcQFgnqHdieiyHFC8LEP8nezmbSAKq"
      }
    }
  }
} as const);

export type SupportFixedAmount = keyof typeof SUPPORT_CONFIG.stripe.links;
export type SupportAmount = SupportFixedAmount | "custom";
export type SupportCurrency = keyof typeof SUPPORT_CONFIG.crypto.wallets;
