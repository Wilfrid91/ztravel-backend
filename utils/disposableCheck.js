// utils/disposableCheck.js
import { createRequire } from 'module'

const require = createRequire(import.meta.url)

// require gère le JSON sans attribut d'import, quelle que soit la version de Node
const disposableDomains = require('disposable-email-domains')

const disposableSet = new Set(
  (Array.isArray(disposableDomains) ? disposableDomains : []).map((d) =>
    d.toLowerCase(),
  ),
)

if (disposableSet.size < 1000) {
  throw new Error("Liste des domaines jetables non chargée — vérifier l'import")
}

export const isDisposableEmail = (email) => {
  if (!email) return false
  const domain = email.toLowerCase().split('@')[1]
  if (!domain) return false
  return disposableSet.has(domain)
}
