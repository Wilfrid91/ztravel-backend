import mongoose from 'mongoose'

// Schéma pour une étape (ex: "Télécharger Astrill")
const StepSchema = new mongoose.Schema({
  number: {
    type: Number,
    required: true,
  },
  title: {
    type: String,
    required: true,
  },
  instructions: {
    type: [String],
    default: [],
  },
})

// Schéma pour une sous-section (ex: "Installer, configurer et tester votre VPN")
const SubsectionSchema = new mongoose.Schema({
  // "1.1", "1.10"… → String, pas Number (2.10 serait ambigu en float)
  id: {
    type: String,
    required: true,
  },
  title: {
    type: String,
    required: true,
  },
  // Pas de unique ici : sans effet sur des sous-documents imbriqués.
  // L'unicité des anchors est validée applicativement (voir plus bas).
  anchor: {
    type: String,
    required: true,
  },
  description: {
    type: String,
  },
  remark: {
    type: [String],
    default: [],
  },
  images: {
    type: [String],
    default: [],
  },
  steps: {
    type: [StepSchema],
    default: [],
  },
  items: {
    type: [String],
    default: [],
  },
})

// Schéma pour une section (ex: "Préparer son téléphone et Internet")
const SectionSchema = new mongoose.Schema({
  id: {
    type: Number,
    required: true, // 1 à 5 : Number est correct ici
  },
  title: {
    type: String,
    required: true,
  },
  anchor: {
    type: String,
    required: true,
  },
  // Champ supprimé : absent du JSON d'origine
  subsections: {
    type: [SubsectionSchema],
    default: [],
  },
})

// Schéma principal
const TableOfContentsSchema = new mongoose.Schema(
  {
    image: { type: String },
    title: {
      type: String,
      required: true,
    },
    sections: {
      type: [SectionSchema],
      default: [],
    },
  },
  // timestamps: true gère createdAt et updatedAt automatiquement
  { timestamps: true },
)

// ===================================================================
// VALIDATION : unicité des ids et des anchors (impossible à
// garantir avec des index sur des sous-documents imbriqués)
//  Middleware Mongoose (un "hook") : s'exécute automatiquement juste
// avant chaque validation (donc avant chaque .save() // ou .create()
// qui déclenche la validation).
/*{
  title: 'Guide pour voyager en Chine',
  sections: [
    { id: 1, anchor: 'telephone', subsections: [...] },
    { id: 2, anchor: 'paiement',  subsections: [...] },
    ...
  ]
}
| Itération | `section.id` | `sectionIds` avant | `sectionIds.has(id)` ? | Action |
| --- | --- | --- | --- | --- |
| 1 | `1` | `{}` | non → OK | `add(1)` → `{1}` |
| 2 | `2` | `{1}` | non → OK | `add(2)` → `{1, 2}` |
| 3 | `1` | `{1, 2}` | **oui → doublon !** | `errors.push(...)` |
// ====================================================================
*/
TableOfContentsSchema.pre('validate', function (next) {
  const errors = []

  const sectionIds = new Set()
  const sectionAnchors = new Set()
  // this.sections → les données réelles du document.
  for (const section of this.sections || []) {
    if (sectionIds.has(section.id)) {
      errors.push(`id de section dupliqué : ${section.id}`)
    }
    if (sectionAnchors.has(section.anchor)) {
      errors.push(`anchor de section dupliqué : ${section.anchor}`)
    }
    sectionIds.add(section.id)
    sectionAnchors.add(section.anchor)

    const subIds = new Set()
    const subAnchors = new Set()

    for (const sub of section.subsections || []) {
      if (subIds.has(sub.id)) {
        errors.push(`id de sous-section dupliqué : ${section.id}.${sub.id}`)
      }
      if (subAnchors.has(sub.anchor)) {
        errors.push(`anchor de sous-section dupliqué : ${sub.anchor}`)
      }
      subIds.add(sub.id)
      subAnchors.add(sub.anchor)
    }
  }

  if (errors.length > 0) {
    return next(new Error(errors.join(' ; ')))
  }
  next()
})

// Nom de collection explicite (Mongoose produirait "tableofcontents" en minuscules)
export default mongoose.model(
  'SimulateurDouane',
  TableOfContentsSchema,
  'SimulateurDouaneSchema',
)
