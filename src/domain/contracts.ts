// Apenas tipos. O navegador continua carregando os módulos JavaScript diretamente.
export type TransactionType = "income" | "expense";

export interface Account {
  id: string;
  name: string;
  currency: "BRL";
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
};

export interface AppState {
  schemaVersion: number;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring?: MonthlyRule[];
}
