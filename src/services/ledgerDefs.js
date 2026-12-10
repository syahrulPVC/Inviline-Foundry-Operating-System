/**
 * Definisi murni (tanpa storage) untuk Licensing & Royalty Ledger —
 * dipakai ledgerService dan scripts/check-i18n.mjs.
 */
export const CURRENCIES = ['USD', 'IDR', 'EUR', 'GBP', 'AUD', 'CAD', 'SGD', 'JPY'];
export const ROYALTY_STATUS = ['PENDING', 'REPORTED', 'PAID', 'DISPUTED'];
export const LICENSE_TYPES = ['EXTENDED', 'CUSTOM', 'ENTERPRISE', 'EXCLUSIVE'];
export const LICENSE_SCOPES = ['web', 'app', 'broadcast', 'client', 'print', 'ebook', 'logo'];
export const INVOICE_STATUS = ['NOT_INVOICED', 'INVOICED', 'PAID', 'OVERDUE'];
export const HANDOVER_STATUS = ['PENDING', 'DELIVERED'];
export const VALIDITY = ['ACTIVE', 'EXPIRING', 'EXPIRED', 'PERPETUAL', 'UPCOMING'];
