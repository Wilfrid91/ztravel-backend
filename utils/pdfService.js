import jaroWinkler from 'jaro-winkler'
import { PassThrough } from 'stream'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { PDFDocumentWithTables } = require('pdfkit-table') // Classe étendue de pdfkit

import sharp from 'sharp'
import removeAccents from 'remove-accents'
import { loadCodeSHCache, getIdfIndex } from './loadCodeSHCache.js'
import { env } from 'node:process'

// Elle supprime les mots grammaticaux inutiles
export const STOPWORDS = [
  'de',
  'du',
  'la',
  'le',
  'les',
  'des',
  'en',
  'pour',
  'avec',
  'sans',
  'au',
  'aux',
  'd',
  'l',
  'un',
  'une',
  'et',
  'ou',
  'article',
  'articles',
  'autre',
  'autres',
  'chapitre',
  'present',
  'vises',
  'produits',
]

/**
 * Cette version supprime les doublons : si « aluminium » apparaît plusieurs fois dans la description, il ne sera conservé qu'une seule fois dans la liste des mots-clés
 */
function extractKeywords(text) {
  return [
    ...new Set(
      normalize(text)
        .split(' ')
        .map((w) => w.replace(/[^a-z0-9]/g, ''))
        .filter((w) => w.length > 2 && !STOPWORDS.includes(w)),
    ),
  ]
}

export const generateMchtAndCustCopy = (transaction, type, qrcode) => {
  return new Promise((resolve, reject) => {
    try {
      const now = new Date()
      //const doc = new PDFDocument()
      const doc = new PDFDocumentWithTables()
      const stream = new PassThrough()
      const chunks = []

      doc.pipe(stream)

      stream.on('data', (chunk) => chunks.push(chunk))
      // le buffer final n’est renvoyé que quand le stream émet end.
      stream.on('end', () => resolve(Buffer.concat(chunks)))
      stream.on('error', reject)

      // HEADER LOGO
      //doc.fontSize(20).text('LOGO ICI', { align: 'center' })
      doc.image('assets/logo.png', 40, 20, { width: 70 })
      doc.moveDown(1)

      // INFOS MARCHAND
      //doc.fontSize(14).text('Zinsou Travel Consulting SRL', { align: 'center' })
      doc
        .fontSize(10)
        .text('6 cours de la marne, 33800 Bordeaux', { align: 'center' })
      doc.text('+33 0559040100', { align: 'center' })
      doc.text('Numéro IFU: 06466570485', { align: 'center' })
      doc.text(`Date: ${now.toLocaleDateString()}`, { align: 'center' })
      doc.text(`Heure: ${now.toLocaleTimeString()}`, { align: 'center' })
      doc.moveDown(2)

      doc
        .fontSize(14)
        .text(type === 'client' ? 'RECU CLIENT' : 'RECU MARCHAND', {
          align: 'center',
        })
      doc.moveDown(2)

      // INFOS CLIENT

      // --- MARGES (UNE SEULE FOIS) ---
      const leftMargin = doc.page.margins?.left ?? 72
      const rightMargin = doc.page.margins?.right ?? 72
      const pageWidth = doc.page.width - leftMargin - rightMargin

      // --- TABLEAU PRODUIT ---
      doc.fontSize(12)

      const startX = leftMargin
      let currentY = doc.y

      const colItem = startX
      const colQty = startX + 80
      const colPrix = startX + 140
      const colTva = startX + 200
      const colMontant = startX + 260

      doc.text('Item', colItem, currentY)
      doc.text('Qty', colQty, currentY)
      doc.text('Prix', colPrix, currentY)
      doc.text('TVA', colTva, currentY)
      doc.text('Montant XOF', colMontant, currentY)

      // --- TRAIT SOUS LES EN-TÊTES ---
      const lineY = currentY + 15
      doc
        .moveTo(leftMargin, lineY)
        .lineTo(leftMargin + pageWidth, lineY)
        .stroke()

      currentY = lineY + 10

      //currentY += 20

      doc.text('100', colItem, currentY)
      doc.text('1', colQty, currentY)
      doc.text(transaction.amount.toFixed(2), colPrix, currentY)
      doc.text('18%', colTva, currentY)
      doc.text((transaction.amount * 0.18).toFixed(2), colMontant, currentY)

      doc.moveDown(2)

      // --- TOTAL À PAYER ---
      const totalLabel = 'Total à payer:'
      const totalAmount = `${transaction.amount.toFixed(2)} XOF`
      const totalWidth = doc.widthOfString(totalAmount)

      // --- PAYÉ PAR ---
      const psp = `${transaction.method}`

      let y = doc.y

      // --- TOTAL À PAYER ---
      doc.text(totalLabel, leftMargin, y)
      doc.text(totalAmount, leftMargin + pageWidth - totalWidth, y)

      doc.moveDown(2)

      // --- PAYÉ PAR ---
      doc.text('Payé par :', leftMargin)
      doc.moveDown(1)

      // --- PSP + MONTANT ---
      y = doc.y
      doc.text(psp, leftMargin, y)
      doc.text(totalAmount, leftMargin + pageWidth - totalWidth, y)

      doc.moveDown(2)

      // --- IDENTIFIANT CLIENT MTN MOMO ---
      const idLabel = 'Identifiant client MTN MOMO:'
      const idValue = transaction.financialTransactionId ?? ''
      const idWidth = doc.widthOfString(idValue)

      y = doc.y
      doc.text(idLabel, leftMargin, y)
      doc.text(idValue, leftMargin + pageWidth - idWidth, y)

      doc.moveDown(2)

      // --- TYPE ---
      y = doc.y

      const typeLabel = 'Type'
      const typeValue = 'BIENS & SERVICES'
      const typeWidth = doc.widthOfString(typeValue)

      doc.text(typeLabel + ':', leftMargin, y)
      doc.text(typeValue, leftMargin + pageWidth - typeWidth, y)

      doc.moveDown(2)

      // IMPORTANT : réinitialiser X
      doc.x = leftMargin

      // --- STATUT ---
      doc
        .fontSize(12)
        .text('PAIEMENT ACCEPTE', { align: 'center', underline: true })
      doc.moveDown(2)

      // --- DESCRIPTION ---
      doc.text(
        'Achat d’un pack de 3 jetons destinés à la génération d’attestations de vérification documentaire (AVD) sur zTravel Consulting ©. Scannez ce reçu pour en vérifier l’authenticité.',
        { align: 'center' },
      )
      doc.moveDown(1)

      const qrSize = 140
      const qrX = leftMargin + (pageWidth - qrSize) / 2

      // VÉRIFICATION CRITIQUE avant d'ajouter l'image
      if (!qrcode || !Buffer.isBuffer(qrcode) || qrcode.length === 0) {
        console.error("QR Code invalide, impossible d'ajouter l'image")
        // Option 1: Ajouter un texte d'erreur
        doc.text('QR Code indisponible', { align: 'center' })
        doc.end()
        return
      }

      doc.image(qrcode, qrX, doc.y, {
        width: qrSize,
        height: qrSize,
      })

      // --- SECTION MARCHAND ---
      if (type === 'marchand') {
        doc.fontSize(14).text('RECU MARCHAND', { align: 'center' })
        doc.moveDown(1)

        doc.fontSize(12).text(`Date: ${now.toLocaleDateString()}`)
        doc.text(`Time: ${now.toLocaleTimeString()}`)
        doc.text(`Wallet: ${transaction.phone}`)
        doc.text(`Wallet type: MSISDN`)
        doc.text(`Auth. code: 123456`)
        doc.text(`External ID: ${transaction.externalId}`)
        doc.text(
          `Financial Transaction ID: ${transaction.financialTransactionId}`,
        )
        doc.text(`payerMessage: ${transaction.rawResponse?.payerMessage}`)
        doc.text(`payeeNote: ${transaction.rawResponse?.payeeNote}`)
        doc.text(`Reference: ${transaction.referenceId}`)
        doc.text(`Type: BIENS & SERVICES`)
        doc.moveDown(1)

        doc.fontSize(16).text(`TOTAL XOF ${transaction.amount.toFixed(2)}`, {
          align: 'center',
        })
        doc.fontSize(18).text('APPROVED', { align: 'center', underline: true })
        doc.moveDown(2)

        doc
          .fontSize(10)
          .text(
            "Achat d'un forfait de 6 mois pour la génération d'attestation de vérification documentaire (AVD) sur zTravel Consulting ©. Scannez ce reçu pour en vérifier l’authenticité.",
            { align: 'center' },
          )
      }

      doc.end()
    } catch (error) {
      reject(error)
    }
  })
}

function computeCIF(shipping) {
  const fob = Number(shipping.freeOnBoardFromOriginatePort) || 0
  const other = Number(shipping.otherCharges) || 0
  const freight = Number(shipping.oceanFreight) || 0
  const insurance = Number(shipping.insurance) || 0

  switch (shipping.incoterm.toUpperCase()) {
    case 'EXW':
      return fob + other + freight + insurance
    case 'FOB':
    case 'CFR':
    case 'CIF':
      return fob + freight + insurance
    default:
      throw new Error('Incoterm non supporté')
  }
}

function computeCurrency(shipping) {
  switch (shipping.devise) {
    case 'EUR':
      return 656
    case 'USD':
      return 550
    case 'GBP':
      return 751
    case 'CAD':
      return 408.5
    case 'CHF':
      return 710.76
    case 'XOF':
    case 'XAF':
      return 1
    default:
      throw new Error('Devise non supportée')
  }
}

/*
1. Le moteur de matching intelligent (backend)
🔧 A. Normalisation du texte
*/
// Normalisation propre
function normalize(text) {
  return removeAccents(text.toLowerCase())
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Précalculé une fois sur tout le cache (pas à chaque requête !)
/**
 *
 * @returns Tous les mots pèsent pareil : "pneumatiques" et "neufs" valent 5 points chacun. Or "neufs", "types", "utilises" apparaissent dans des centaines d'entrées SH. Ce sont les mots rares et spécifiques qui doivent peser lourd (moturation, porcine, engins...). C'est exactement le rôle d'un poids IDF.
 */
/*
function computeScore(productDescription, codeDescription) {
  if (!productDescription || !codeDescription) return 0

  const pWords = extractKeywords(productDescription)
  const dWords = extractKeywords(codeDescription)

  let score = 0
  const matchedWords = new Set()

  for (const w1 of pWords) {
    let bestMatch = 0

    for (const w2 of dWords) {
      const similarity = jaroWinkler(w1, w2)
      bestMatch = Math.max(bestMatch, similarity)
    }

    if (bestMatch >= 0.9) {
      score += 5
      matchedWords.add(w1)
    } else if (bestMatch >= 0.8) {
      score += 3
      matchedWords.add(w1)
    } else if (bestMatch >= 0.7) {
      score += 1
      matchedWords.add(w1)
    }
  }

  return score
} */

function computeScore(productDescription, candidateKeywords, idf) {
  if (!productDescription || !candidateKeywords) {
    return 0
  }

  const pWords = extractKeywords(productDescription)

  const dWords = new Set(candidateKeywords)

  const weightOf = (w) => idf?.get(w) ?? 1

  let score = 0
  let matchedProductWeight = 0
  let totalProductWeight = 0

  for (const w1 of pWords) {
    const w1Weight = weightOf(w1)

    totalProductWeight += w1Weight

    // Match exact ultra rapide
    if (dWords.has(w1)) {
      score += 20 * w1Weight
      matchedProductWeight += w1Weight
      continue
    }

    let bestMatch = 0

    for (const w2 of dWords) {
      bestMatch = Math.max(bestMatch, jaroWinkler(w1, w2))
    }

    if (bestMatch >= 0.9) {
      score += 5 * w1Weight
      matchedProductWeight += w1Weight
    } else if (bestMatch >= 0.8) {
      score += 3 * w1Weight
      matchedProductWeight += w1Weight
    } else if (bestMatch >= 0.7) {
      score += 1 * w1Weight
    }
  }

  const coverage =
    totalProductWeight > 0 ? matchedProductWeight / totalProductWeight : 0

  return score * (0.5 + 0.5 * coverage)
}

export const findBestCodeSH = async (productDescription) => {
  if (!productDescription?.trim()) {
    return null
  }

  const normalize = (value = '') =>
    value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()

  const description = normalize(productDescription)

  const keywords = extractKeywords(productDescription)

  if (!keywords.length) {
    return null
  }

  const normalizedKeywords = keywords.map(normalize)

  const cache = await loadCodeSHCache()
  const idf = getIdfIndex()

  if (!Array.isArray(cache) || cache.length === 0) {
    return null
  }

  const topCandidates = []

  for (const item of cache) {
    const candidateDescription =
      item.normalizedDescription || normalize(item.description || '')
    // item.keywords from loadCodeSHCache.js
    const baseScore = computeScore(description, item.keywords, idf)

    if (baseScore <= 0) {
      continue
    }

    let keywordMatches = 0

    for (const keyword of normalizedKeywords) {
      if (candidateDescription.includes(keyword)) {
        keywordMatches++
      }
    }

    const finalScore = baseScore + keywordMatches

    if (finalScore <= 0) {
      continue
    }

    const candidate = {
      ...item,
      score: finalScore,
    }

    if (
      topCandidates.length < 5 ||
      finalScore > topCandidates[topCandidates.length - 1]?.score
    ) {
      topCandidates.push(candidate)

      topCandidates.sort((a, b) => b.score - a.score)

      if (topCandidates.length > 5) {
        topCandidates.pop()
      }
    }
  }

  if (topCandidates.length === 0) {
    return null
  }

  const best = topCandidates[0]
  const second = topCandidates[1]

  console.log(
    '[SH]',
    productDescription,
    '=>',
    best.code,
    `(score=${best.score})`,
  )

  if (best.score < 2) {
    return null
  }

  const needsReview = !!second && best.score - second.score < 2

  return {
    ...best,
    needsReview,
    candidates: topCandidates,
  }
}

function computeArticleTaxes(productValueCFA, codeSH, shipping) {
  const {
    tauxPCS,
    tauxPC,
    tauxPS,
    tauxDD,
    tauxRAU,
    tauxTVA,
    tauxAIB,
    tauxRS,
    //tauxDA,
  } = codeSH

  if (process.env.NODE_ENV !== 'production') {
    console.log('PAYS : ', shipping.pays)
  }
  const tx = (taux) => productValueCFA * (taux / 100)

  switch (shipping.pays) {
    case 'BJ': {
      const PCS = tx(tauxPCS)
      const PC = tx(tauxPC)
      const PS = tx(tauxPS)
      const DD = tx(tauxDD)
      const RS = tx(tauxRS)
      const RAU = tx(tauxRAU)
      const AIB = tx(tauxAIB)

      // TVA => Valeur du produit + toutes les taxes :
      const TVA =
        (productValueCFA + PCS + PC + PS + DD + RAU + AIB + RS) *
        (tauxTVA / 100)

      const total = PCS + PC + PS + DD + RAU + TVA + AIB + RS
      return {
        PCS,
        PC,
        PS,
        DD,
        RAU,
        TVA,
        AIB,
        RS,
        //DA,
        total,
      }
    }
    case 'CI': {
      const PCS = tx(tauxPCS)
      const PC = tx(tauxPC)
      const PS = tx(tauxPS)
      const DD = tx(tauxDD)
      const RS = tx(tauxRS)

      const TVA = (productValueCFA + DD + PCS + PC + PS + RS) * (tauxTVA / 100)
      const total = DD + PCS + PC + PS + RS + TVA

      return { DD, PCS, PC, PS, RS, RAU: 0, AIB: 0, TVA, total }
    }
    case 'TG': // TOGO
    case 'GH': // GHANA
    case 'SN': // SENEGAL
      throw new Error(`Barème non disponible pour ${shipping.pays}`)
    default:
      throw new Error('Pays non supportée')
  }
}

/**
 * Fonction métier : computeAVD()
 * Elle ne génère pas de PDF.
 * Elle retourne les données enrichies.
 */
export const computeAvdProduct = async (products, shipping) => {
  // Total en devise d'origine
  // Valeur initiale accumulater s = 0
  const totalDevise = products.reduce((s, p) => s + Number(p.prixTotal), 0)

  // CIF en devise
  // Étape 1 — Calcul du CIF => CIF= Valeur FOB + Fret + Assurance
  const cifDevise = computeCIF(shipping)

  // Taux de change
  const exchangeRate = computeCurrency(shipping)

  // CIF en CFA
  const cifCFA = cifDevise * exchangeRate

  let totalContainer = 0
  const enrichedArticles = []

  for (const product of products) {
    const valeurDevise = Number(product.prixTotal)

    // Part du produit dans le conteneur
    // (15000/25000)*656*(fob + insurance + freight)
    const partCFA = (valeurDevise / totalDevise) * cifCFA
    const bestCode = await findBestCodeSH(product.description)

    if (process.env.NODE_ENV !== 'production') {
      console.log(bestCode)
    }

    if (!bestCode) {
      enrichedArticles.push({
        ...product,
        valeurCFA: partCFA,
        codeSH: 'N/A',
        taxes: null,
        error: 'Code SH introuvable',
      })
      continue
    }

    const taxes = computeArticleTaxes(partCFA, bestCode, shipping)

    enrichedArticles.push({
      ...product,
      valeurCFA: partCFA,
      codeSH: bestCode.code,
      taxes,
      score: bestCode.score,
    })

    totalContainer += taxes.total
  }

  return { cifCFA, articles: enrichedArticles, totalContainer }
}

function computeCIFVehicle(shipping) {
  const fob = Number(shipping.freeOnBoardFromOriginatePort) || 0
  const other = Number(shipping.otherCharges) || 0
  const freight = Number(shipping.oceanFreight) || 0
  const insurance = Number(shipping.insurance) || 0

  switch (shipping.incoterm.toUpperCase()) {
    case 'EXW':
      return fob + other + freight + insurance
    case 'FOB':
    case 'CFR':
    case 'CIF':
      return fob + freight + insurance
    default:
      throw new Error('Incoterm non supporté')
  }
}

/**
 * Un véhicule est considéré comme neuf s'il a moins de 12 mois et moins de 6 000 km
 * Boolen return true or false
 * @param {*} vehicle
 * @returns
 */
function isVehicleNew(vehicle) {
  const currentYear = new Date().getFullYear()
  const age = currentYear - Number(vehicle.anneeFabrication)
  const km = Number(vehicle.kilometrage)

  return age <= 1 && km <= 6000
}

/**
 * Taux droit de douane Benin
 * @param {} vehicle
 * @returns
 */
function getTauxDD(vehicle) {
  return isVehicleNew(vehicle) ? 5 : 20
}

/**
 * Taux droit de douane Cote d'Ivoire
 * @param {*} vehicle
 * @returns
 */

function getTauxDDCI(vehicle) {
  if (
    vehicle.vehicleType === 'Utilitaire' ||
    vehicle.vehicleType === 'Poids lourd'
  )
    return 15
  return 20 // tourisme
}

function computeVehicleTaxes(vehicle, partCFA, shipping) {
  if (process.env.NODE_ENV !== 'production') {
    console.log('PAYS : ', shipping.pays)
  }
  switch (shipping.pays) {
    case 'BJ': {
      // CIF individuel (répartition simple)
      // Prix d'un vehicule prix individuellement
      const CIF = partCFA

      // Droit de douane (sur CIF)
      // 5% neuf - 20% occasion
      const tauxDD = getTauxDD(vehicle)
      const DD = CIF * (tauxDD / 100)

      // TSTAT = 1%
      const TSTAT = CIF * 0.01

      // TD = 0.5%
      const TD = CIF * 0.005

      // TVA (uniquement occasion) — base complète : CIF + DD + TSTAT + TD
      // Au Benin, pas de TVA sur véhicule neuf
      const TVA = isVehicleNew(vehicle) ? 0 : (CIF + DD + TSTAT + TD) * 0.18

      // Total taxes
      const totalTaxes = isVehicleNew(vehicle)
        ? DD + TSTAT + TD
        : DD + TVA + TSTAT + TD

      return { DD, TSTAT, TD, TVA, tauxDD, totalTaxes }
    }

    case 'CI': {
      // Éligibilité : 5 ans max pour un VP (décret 2017-792)
      const currentYear = new Date().getFullYear()
      const age = currentYear - Number(vehicle.anneeFabrication)
      const vehicleType = String(vehicle.vehicleType)

      if (vehicleType === 'Tourisme' && age > 5) {
        const error = new Error(
          `Ce véhicule de tourisme est âgé de ${age} ans. La limite autorisée à l'importation en Côte d'Ivoire est de 5 ans (décret n° 2017-792).`,
        )
        error.statusCode = 422 // Les données sont reçues, mais elles ne respectent pas la règle métier.
        error.code = 'VEHICLE_AGE_EXCEEDED' // Identifiant permettant de reconnaître précisément l'erreur.
        throw error // message lisible destiné au client.
      }

      // Taux DD véhicules CI : Tourissme 20%, Utilitaire 15%, Poids lourd 10% (à affiner par code SH)
      const tauxDD = getTauxDDCI(vehicle)

      // Prix d'un vehicule prix individuellement
      const CIF = partCFA
      const DD = CIF * (tauxDD / 100)
      // Taxes spécifiques CI (sur CIF)
      const TA = CIF * 0.026 // taxe additionnelle
      const CHARGE_CIF = CIF * 0.01 // charge CIF
      const RS = CIF * 0.01 // Redevance statistique
      const PCS = CIF * 0.008 // Prélèvement communautaire de solidarité UEMOA
      const PC = CIF * 0.005 // Prélèvement communautaire de la CEDEAO
      const PUA = CIF * 0.002 // Prélèvement de l'Union africaine

      // Droit d'accise : 10% si puissance fiscale >= 13 CV
      const ACCISE = Number(vehicle.puissanceFiscal) >= 13 ? CIF * 0.1 : 0

      // TVA 18% — NEUF ET OCCASION — sur base majorée complète
      const TVA =
        (CIF + DD + TA + CHARGE_CIF + RS + PCS + PC + PUA + ACCISE) * 0.18

      const totalTaxes =
        DD + TVA + TA + CHARGE_CIF + RS + PCS + PC + PUA + ACCISE

      return {
        DD,
        TVA,
        TA,
        CHARGE_CIF,
        RS,
        PCS,
        PC,
        PUA,
        ACCISE,
        tauxDD,
        totalTaxes,
      }
    }

    case 'TG':
    case 'GH':
    case 'SN':
      throw new Error(
        `Barème non disponible pour ${shipping.pays} pour le moment`,
      )
    default:
      throw new Error('Pays non supportée')
  }
}

export const computeAvdVehicle = async (vehicles, shipping) => {
  const totalDevise = vehicles.reduce(
    (acc, vehicle) => acc + Number(vehicle.prixTotal),
    0,
  )

  if (process.env.NODE_ENV !== 'production') {
    console.log('TOTAL DEVISES', totalDevise)
  }

  let totalContainer = 0
  const enrichedArticles = []
  // CIF en devise
  // Étape 1 — Calcul du CIF => CIF= Valeur FOB + Fret + Assurance
  const cifDevise = computeCIFVehicle(shipping)

  // console.log('computeCIFVehicle(shipping) =', cifDevise)

  // Taux de change
  const exchangeRate = computeCurrency(shipping)

  // CIF en CFA
  const cifCFA = cifDevise * exchangeRate

  // FOR LOOP
  for (const vehicle of vehicles) {
    // valeur de chaque véhicule
    const valeurDevise = Number(vehicle.prixTotal)

    // Part du produit dans le conteneur
    const partCFA = (valeurDevise / totalDevise) * cifCFA

    const taxes = computeVehicleTaxes(vehicle, partCFA, shipping)

    if (process.env.NODE_ENV !== 'production') {
      console.log(taxes)
    }
    enrichedArticles.push({
      ...vehicle,
      valeurCFA: partCFA,
      taxes, // { DD, TSTAT, TD, TVA, tauxDD, totalTaxes }
    })

    totalContainer += taxes.totalTaxes
  }

  return { cifCFA, articles: enrichedArticles, totalContainer }

  /*return vehicles.map((v) => {
    // CIF individuel (répartition simple)
    const CIF = Number(v.prixTotal) + cifCFA / vehicles.length

    // Droit de douane (sur CIF)
    const tauxDD = getTauxDD(v)
    const DD = CIF * (tauxDD / 100)

    // TSTAT = 1%
    const TSTAT = CIF * 0.01

    // TD = 0.5%
    const TD = CIF * 0.005

    // TVA (uniquement occasion) — base complète : CIF + DD + TSTAT + TD
    // Au Benin, pas de TVA sur véhicule neuf
    const TVA = isVehicleNew(v) ? 0 : (CIF + DD + TSTAT + TD) * 0.18

    // Total taxes
    const totalTaxes = isVehicleNew(v) ? DD + TSTAT + TD : DD + TVA + TSTAT + TD

    // retourne un tableau d'objets
    return {
      ...v,
      CIF,
      tauxDD,
      DD,
      TVA,
      TSTAT,
      TD,
      totalTaxes,
      isNew: isVehicleNew(v),
    }
  })*/
}
