CREATE TABLE IF NOT EXISTS boutique_code_compteurs (
  boutique_id UUID PRIMARY KEY REFERENCES boutiques(id) ON DELETE CASCADE,
  next_number INT NOT NULL CHECK (next_number > 0)
);

WITH duplicated_codes AS (
  SELECT id, boutique_id,
    ROW_NUMBER() OVER (PARTITION BY boutique_id, code_live ORDER BY created_at, id) AS duplicate_number
  FROM produits
  WHERE code_live IS NOT NULL
), duplicate_boutiques AS (
  SELECT DISTINCT boutique_id FROM duplicated_codes WHERE duplicate_number > 1
), code_max AS (
  SELECT p.boutique_id,
    COALESCE(MAX(CASE WHEN p.code_live ~ '^[A-Z]+[0-9]+$' THEN substring(p.code_live from '[0-9]+$')::int END), 11) AS highest
  FROM produits p
  JOIN duplicate_boutiques b ON b.boutique_id = p.boutique_id
  GROUP BY p.boutique_id
), reassign AS (
  SELECT d.id, d.boutique_id, m.highest,
    ROW_NUMBER() OVER (PARTITION BY d.boutique_id ORDER BY d.id) AS new_number
  FROM duplicated_codes d
  JOIN code_max m ON m.boutique_id = d.boutique_id
  WHERE d.duplicate_number > 1
)
UPDATE produits p
SET code_live = 'B' || (r.highest + r.new_number)::text
FROM reassign r
WHERE p.id = r.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_produits_boutique_code_live
  ON produits (boutique_id, code_live)
  WHERE code_live IS NOT NULL;

ALTER TABLE commandes
  ADD COLUMN IF NOT EXISTS request_key UUID NOT NULL DEFAULT uuid_generate_v4();
CREATE UNIQUE INDEX IF NOT EXISTS idx_commandes_boutique_request_key
  ON commandes (boutique_id, request_key);

INSERT INTO boutique_code_compteurs (boutique_id, next_number)
SELECT b.id, COALESCE(MAX(CASE WHEN p.code_live ~ '^[A-Z]+[0-9]+$' THEN substring(p.code_live from '[0-9]+$')::int END), 11) + 1
FROM boutiques b
LEFT JOIN produits p ON p.boutique_id = b.id
GROUP BY b.id
ON CONFLICT (boutique_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS mouvements_stock (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  boutique_id UUID NOT NULL REFERENCES boutiques(id) ON DELETE CASCADE,
  produit_id UUID NOT NULL REFERENCES produits(id),
  commande_id UUID REFERENCES commandes(id) ON DELETE SET NULL,
  type VARCHAR(20) NOT NULL CHECK (type IN ('entree','sortie','vente','retour','ajustement')),
  quantite INT NOT NULL CHECK (quantite <> 0),
  stock_apres INT NOT NULL CHECK (stock_apres >= 0),
  note VARCHAR(240),
  date TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mouvements_stock_boutique_date
  ON mouvements_stock(boutique_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_mouvements_stock_produit_date
  ON mouvements_stock(produit_id, date DESC);

ALTER TABLE produits ADD CONSTRAINT produits_stock_total_non_negatif
  CHECK (stock_total >= 0) NOT VALID;
