// src/services/commentParser.js
// Détecte les codes produits et les intentions d'achat dans les commentaires live

export const normaliserCode = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/**
 * Extrait un code court (ex. B12) même écrit « B 12 » ou « je prends B12 x2 ».
 */
export function extraireCodeProduit(texte) {
  const compact = String(texte || '').toUpperCase().replace(/[^A-Z0-9]+/g, '')
  const match = compact.match(/(?:JEPRENDS|JEVEUX|JACHETE|JACHETTE|RESERVE|JELEVEUX|COMMANDE|JEENPRENDS|POURMOI)?([A-Z]{1,4}\d{1,5})/)
  return match ? normaliserCode(match[1]) : null
}

/**
 * Mots-clés qui indiquent une intention d'achat
 * Adapté pour le contexte ivoirien / francophone
 */
const KEYWORDS = {
  PURCHASE: [
    "je prends",
    "je veux",
    "je commande",
    "j'achète",
    "j'achat",
    "commande",
    "je take",
    "i want",
    "add",
    "je le veux",
    "réserve",
    "reserve",
    "je réserve",
    "+1",
    "+2",
    "+3",
    "+4",
    "+5",
    "je veux ça",
    "c'est pour moi",
    "pour moi",
    "j'en veux",
    "je prend",
    "send me",
    "j'en prends",
  ],
  QUESTION: [
    "prix",
    "combien",
    "disponible",
    "taille",
    "couleur",
    "livraison",
    "?",
  ],
  // On pourrait ajouter des mots-clés pour les variantes
  COLORS: [
    "rouge",
    "bleu",
    "vert",
    "noir",
    "blanc",
    "rose",
    "jaune",
    "orange",
    "violet",
    "marron",
    "gris",
  ],
  SIZES: [
    "xs",
    "sm",
    "s",
    "m",
    "l",
    "xl",
    "xxl",
    "36",
    "37",
    "38",
    "39",
    "40",
    "41",
    "42",
    "43",
    "44",
  ],
};

// Utilitaire : échapper les caractères spéciaux pour inclusion sûre dans un RegExp
const escapeForRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Construire des patterns sûrs en échappant chaque mot-clé
const purchasePattern = KEYWORDS.PURCHASE.map(escapeForRegex).join("|");
const questionPattern = KEYWORDS.QUESTION.map(escapeForRegex).join("|");

// Utiliser des bornes de token plus permissives (début/fin de mot ou espace)
const TOKEN_BOUNDARY_START = "(?<!\\S)";
const TOKEN_BOUNDARY_END = "(?!\\S)";

const PURCHASE_REGEX = new RegExp(
  `${TOKEN_BOUNDARY_START}(${purchasePattern})${TOKEN_BOUNDARY_END}`,
  "i",
);
const QUESTION_REGEX = new RegExp(
  `${TOKEN_BOUNDARY_START}(${questionPattern})${TOKEN_BOUNDARY_END}`,
  "i",
);

/**
 * Analyse un commentaire et retourne les infos d'achat détectées
 * @param {string} texte - Texte du commentaire
 * @param {Array} produits - Liste des produits de la boutique
 * @returns {Object|null} { est_commande, produit_detecte, quantite, confiance, variante_hint, texte_original }
 */
export function analyserCommentaire(texte, produits = []) {
  const t = String(texte || '').toLowerCase().trim();
  const est_question = KEYWORDS.QUESTION.some((m) => t.includes(m));
  const codeExtrait = extraireCodeProduit(texte);
  let quantite = 1;
  const quantiteMatch = t.match(/(?:\bx\s*|\*\s*|\+)(\d{1,2})\b/i) || t.match(/(\d{1,2})\s*(?:pi�ces?|unit�s?|exemplaires?|fois)\b/i);
  if (quantiteMatch) quantite = parseInt(quantiteMatch[1], 10);
  quantite = Math.max(1, Math.min(Number.isFinite(quantite) ? quantite : 1, 99));
  let produitDetecte = null;
  let scoreMax = 0;
  if (codeExtrait) {
    produitDetecte = produits.find((prod) => normaliserCode(prod.code_live || '') === codeExtrait) || null;
    if (produitDetecte) scoreMax = 30;
  }
  if (!produitDetecte) {
    for (const prod of produits) {
      const nom = prod.nom.toLowerCase();
      let score = 0;
      for (const mot of nom.split(/\s+/)) if (mot.length > 3 && t.includes(mot)) score += mot.length;
      if (t.includes(nom)) score += 20;
      if (prod.categorie && t.includes(prod.categorie.toLowerCase())) score += 5;
      if (score > scoreMax) { scoreMax = score; produitDetecte = prod; }
    }
  }
  const aUneIntention = Boolean(t.match(PURCHASE_REGEX) || codeExtrait);
  if (!aUneIntention) return { est_commande: false, est_question, texte_original: texte };
  const couleur = KEYWORDS.COLORS.find((c) => t.includes(c));
  const taille = KEYWORDS.SIZES.find((s) => new RegExp(`\b${s}\b`).test(t));
  return {
    est_commande: Boolean(produitDetecte),
    est_question,
    code_detecte: codeExtrait,
    produit_detecte: produitDetecte,
    quantite,
    variante_hint: [couleur, taille].filter(Boolean).join(' ') || null,
    confiance: scoreMax >= 30 ? 'haute' : scoreMax >= 20 ? 'moyenne' : 'basse',
    texte_original: texte,
  };
}
/**
 * Formater une réponse automatique pour le vendeur
 */
export function genererReponse(analyse, produit) {
  if (!analyse.est_commande) return null;

  if (!produit) {
    return `Merci ! Quel produit souhaitez-vous ? 🛍️`;
  }

  const prix = Number(produit.prix).toLocaleString("fr-FR");
  const stock = produit.stock_total;

  if (stock <= 0) {
    return `Désolée, ${produit.nom} est en rupture de stock 😔`;
  }

  if (stock < analyse.quantite) {
    return `Il nous reste seulement ${stock} ${produit.nom}. Vous en voulez ${stock} ? 🙏`;
  }

  return `✅ Commande enregistrée : ${analyse.quantite}x ${produit.nom} = ${(Number(produit.prix) * analyse.quantite).toLocaleString("fr-FR")} FCFA. Envoyez votre adresse ou votre position en MP pour valider la livraison 📍`;
}

