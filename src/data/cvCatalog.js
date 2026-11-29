export const cvCountries = [
  { id: 'de', label: 'Germany' },
  { id: 'ae', label: 'UAE' },
]

export const cvRoles = [
  { id: 'ai-engineer', label: 'AI / ML Engineer' },
  { id: 'data-engineer', label: 'Data Engineer' },
  { id: 'data-analyst', label: 'Data Analyst' },
]

export const cvVariants = [
  { country: 'de', role: 'ai-engineer', headline: 'Junior AI/ML Engineer', summary: 'Python, machine learning, model evaluation and applied AI projects for AI/ML engineering roles in Germany.', version: '191c5a09e40c', downloadName: 'Naman Saini_AI ML Engineer(CV).pdf' },
  { country: 'de', role: 'data-engineer', headline: 'Junior Data Engineer', summary: 'Python and SQL pipelines, PostgreSQL, dbt and data quality for data engineering roles in Germany.', version: 'bd50394fc5b5', downloadName: 'Naman Saini_Data Engineer(CV).pdf' },
  { country: 'de', role: 'data-analyst', headline: 'Junior Data Analyst', summary: 'SQL, Python, dashboards, customer segmentation and forecasting for data analyst roles in Germany.', version: '9db2017d9fdb', downloadName: 'Naman Saini_Data Analyst(CV).pdf' },
  { country: 'ae', role: 'ai-engineer', headline: 'Graduate AI Engineer', summary: 'Machine learning, deep learning, model evaluation and technical projects for AI engineering roles in the UAE.', version: '74cab36a4223', downloadName: 'Naman Saini_AI Engineer(CV).pdf' },
  { country: 'ae', role: 'data-engineer', headline: 'Junior Data Engineer', summary: 'Python ETL, SQL, data modelling and data quality for data engineering roles in the UAE.', version: 'e4bb6bf2ba2f', downloadName: 'Naman Saini_Data Engineer(CV).pdf' },
  { country: 'ae', role: 'data-analyst', headline: 'Data Analyst', summary: 'Python, SQL, dashboards, segmentation and forecasting for data analyst roles in the UAE.', version: '03e5529c12e1', downloadName: 'Naman Saini_Data Analyst(CV).pdf' },
].map(variant => ({
  ...variant,
  id: `${variant.country}-${variant.role}`,
  countryLabel: cvCountries.find(country => country.id === variant.country).label,
  roleLabel: cvRoles.find(role => role.id === variant.role).label,
  url: `/cvs/${variant.country}-${variant.role}.pdf?v=${variant.version}`,
}))

const countryAliases = new Map([
  ['de', 'de'], ['germany', 'de'], ['deutschland', 'de'],
  ['ae', 'ae'], ['uae', 'ae'], ['united-arab-emirates', 'ae'],
])
const roleAliases = new Map([
  ['ai-engineer', 'ai-engineer'], ['ai-ml-engineer', 'ai-engineer'], ['ml-engineer', 'ai-engineer'],
  ['data-engineer', 'data-engineer'], ['data-analyst', 'data-analyst'],
])

const normalize = value => typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s_/]+/g, '-') : ''

export function normalizeCvSelection(selection = {}) {
  const country = countryAliases.get(normalize(selection?.country)) || ''
  const candidateRole = roleAliases.get(normalize(selection?.role)) || ''
  const role = cvVariants.some(variant => variant.country === country && variant.role === candidateRole) ? candidateRole : ''
  return { country, role }
}

export function getCvVariant(selection = {}) {
  const { country, role } = normalizeCvSelection(selection)
  return cvVariants.find(variant => variant.country === country && variant.role === role) || null
}

export const defaultCvRole = 'ai-engineer'

// Vercel supplies the IP-derived ISO country code. Other/unknown countries use UAE.
export function getAutomaticCvSelection(countryCode) {
  return {
    country: typeof countryCode === 'string' && countryCode.trim().toUpperCase() === 'DE' ? 'de' : 'ae',
    role: defaultCvRole,
  }
}
