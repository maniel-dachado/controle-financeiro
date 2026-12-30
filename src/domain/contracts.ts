// Apenas tipos. O navegador continua carregando os módulos JavaScript diretamente.
export type TransactionType = "income" | "expense";

export type PaymentMethod = "account" | "credit_card";

export type AssetClass = "fixed_income" | "stock" | "fii" | "crypto" | "cash" | "other";

export type QuoteSource = "manual" | "fixed_rate" | "crypto_public" | "fx_public" | "edge_b3";

export interface Account {
  id: string;
  name: string;
  currency: "BRL";
}

export interface CreditCard {
  id: string;
  name: string;
  limitCents: number;
  closingDay: number;
  dueDay: number;
  active: boolean;
}

export interface Category {
  id: string;
  name: string;
  kind: TransactionType;
}

export interface Transaction {
  id: string;
  accountId: string;
  categoryId: string;
  type: TransactionType;
  amountCents: number;
  date: string;
  description: string;
  createdAt: string;
  paymentMethod?: PaymentMethod;
  cardId?: string;
  statementMonth?: string;
  /** Débito em conta já registrado, vinculado a uma fatura. */
  settlement?: { cardId: string; month: string };
}

export interface Budget {
  month: string;
  categoryId: string;
  limitCents: number;
}

export type MonthlyRule = Pick<Transaction,
  "id" | "date" | "type" | "description" | "amountCents" | "categoryId" | "accountId"
> & {
  /** Último mês processado ou pulado, no formato YYYY-MM. */
  through: string;
  /** Total de ocorrências incluindo o lançamento inicial (inteiro >= 1). */
  totalMonths?: number;
  /** Mês final inclusivo no formato YYYY-MM. */
  endMonth?: string;
  paymentMethod?: PaymentMethod;
  cardId?: string;
};

export interface InvestmentAsset {
  id: string;
  symbol: string;
  name: string;
  assetClass: AssetClass;
  quantity: number;
  avgCostCents: number;
  currentPriceCents: number;
  quoteSource: QuoteSource;
  annualRateBps?: number;
  purchaseDate: string;
  lastQuotedAt?: string;
  notes?: string;
}

export interface AppState {
  schemaVersion: number;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring?: MonthlyRule[];
  cards?: CreditCard[];
  investments?: InvestmentAsset[];
  theme?: "light" | "dark" | "system";
}
