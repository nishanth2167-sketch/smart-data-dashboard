import { tokenize } from './parsers'

export type ColumnKind =
  | 'Number'
  | 'Date'
  | 'Boolean'
  | 'Category'
  | 'Text'
  | 'ID'
  | 'Constant'
  | 'Empty'

export type SemanticHints = {
  currency?: string
  percent?: boolean
  unit?: string
}

const has = (tokens: string[], words: string[]) =>
  tokens.some((token) => words.includes(token))

// Words in a column name that suggest an identifier / code
export const ID_WORDS = [
  'id', 'uuid', 'guid', 'sku', 'ref', 'reference', 'index', 'serial',
  'sno', 'code', 'isbn', 'ssn', 'pan', 'aadhaar', 'aadhar', 'iban',
]

// Numbers that are really codes (never averaged or charted)
export const CODE_WORDS = [
  'phone', 'mobile', 'contact', 'zip', 'zipcode', 'pin', 'pincode', 'postal',
  'postcode', 'cell', 'fax',
]

// Names that suggest a date. "time" and "day" are left out of the NUMERIC list
// because "Response Time" or "Day" usually hold ordinary numbers.
export const DATE_WORDS = [
  'date', 'time', 'timestamp', 'datetime', 'dob', 'created', 'updated',
  'modified', 'joined', 'joining', 'ordered', 'placed', 'shipped', 'delivered',
  'registered', 'admitted', 'discharged', 'issued', 'expiry', 'expires',
  'epoch', 'ts', 'day',
]
export const NUMERIC_DATE_WORDS = DATE_WORDS.filter((w) => w !== 'time' && w !== 'day')

const MONEY_WORDS = [
  'salary', 'revenue', 'price', 'cost', 'income', 'amount', 'sales', 'profit',
  'fee', 'fees', 'wage', 'wages', 'budget', 'spend', 'expense', 'expenses',
  'payment', 'pay', 'balance', 'fare', 'rent', 'tax', 'discount', 'mrp',
  'turnover', 'earnings', 'bill', 'charge', 'charges',
]
const DURATION_WORDS = ['days', 'day', 'hours', 'weeks', 'months', 'duration', 'tenure']
const PERCENT_WORDS = ['percent', 'percentage', 'pct', 'ratio', 'share']
const QUANTITY_WORDS = [
  'quantity', 'qty', 'units', 'count', 'stock', 'inventory', 'orders',
  'visits', 'clicks', 'views', 'sold', 'items',
]
const SCORE_WORDS = ['score', 'rating', 'marks', 'mark', 'grade', 'gpa', 'cgpa', 'points']
const LOCATION_WORDS = ['country', 'state', 'city', 'region', 'district', 'location', 'zone', 'area', 'town', 'province']

// Words that mean "add these up over time" (everything else is averaged)
export const SUM_WORDS = [
  'revenue', 'sales', 'amount', 'profit', 'cost', 'expense', 'expenses',
  'quantity', 'qty', 'units', 'sold', 'orders', 'spend', 'income', 'total',
  'visits', 'clicks', 'views', 'count', 'items', 'turnover', 'earnings', 'tax', 'taxes',
]

export function nameHas(name: string, words: string[]): boolean {
  return has(tokenize(name), words)
}

// Looks at the column NAME (as whole words, so "Manager" never matches "age")
// plus what we learned from the values (currency symbols, % signs...).
export function detectSemanticType(
  name: string,
  kind: ColumnKind,
  hints: SemanticHints = {}
): string {
  const tokens = tokenize(name)

  if (kind === 'Date') return 'Date'
  if (kind === 'Boolean') return 'Yes/No'
  if (kind === 'Empty') return 'Empty'
  if (kind === 'Constant') return 'Constant'

  if (kind === 'ID') {
    if (has(tokens, ['phone', 'mobile', 'contact', 'cell', 'fax'])) return 'Phone'
    return 'Identifier'
  }

  if (kind === 'Number') {
    if (hints.percent || has(tokens, PERCENT_WORDS)) return 'Percentage'
    if (!hints.currency && has(tokens, DURATION_WORDS)) return 'Duration'
    if (hints.currency || has(tokens, MONEY_WORDS)) return 'Money'
    if (has(tokens, ['age'])) return 'Age'
    if (has(tokens, QUANTITY_WORDS)) return 'Quantity'
    if (has(tokens, SCORE_WORDS)) return 'Score'
    return 'Number'
  }

  if (has(tokens, ['email', 'mail'])) return 'Email'
  if (has(tokens, ['phone', 'mobile'])) return 'Phone'

  if (kind === 'Text') {
    if (has(tokens, ['name', 'firstname', 'lastname', 'fullname', 'surname'])) return 'Name'
    return 'Text'
  }

  // Category
  if (has(tokens, LOCATION_WORDS)) return 'Location'
  return 'Category'
}
