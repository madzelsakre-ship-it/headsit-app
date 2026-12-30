# Plan de construction — Headsit commerce

## État actuel

La Phase 1 est préparée sous forme d'une migration Supabase dans `supabase/migrations/20261229230000_phase1_data_security.sql`. Elle n'a pas encore été appliquée à un projet Supabase. L'application actuelle reste React/JavaScript avec une API Express/PostgreSQL ; elle n'utilise pas encore Supabase Auth, les migrations Supabase ou TypeScript.

Le mode sans compte actuellement conservé est réservé à la démonstration avec des données fictives. Il ne doit pas être ouvert aux données réelles. Toute activation des données réelles devra passer par Supabase Auth et les politiques RLS de cette migration. Pour conserver l'inscription sans vérification par e-mail demandée précédemment, le futur projet Supabase pourra désactiver la confirmation d'e-mail tout en gardant l'authentification obligatoire sur les données réelles.

## Modèle et frontières de sécurité (Phase 1)

- `businesses` et `business_members` définissent les boutiques et leurs utilisateurs/rôles.
- `reseller_links` relie un fournisseur à un revendeur ; l'invitation est `PENDING` et le revendeur doit l'accepter via `accept_reseller_link`.
- `products`, `product_variants`, `product_codes`, `business_product_listings` et `business_stock` portent le catalogue partagé, les codes générés et le stock propre à chaque boutique.
- `stock_allocations` et `stock_allocation_items` portent les lots fournisseur-revendeur. Le fournisseur confirme l'envoi via `dispatch_stock_allocation`; le revendeur confirme la réception via `receive_stock_allocation`.
- `stock_movements` garde une trace signée de chaque mouvement de stock.
- `orders` et `order_items` séparent strictement les commandes et informations client par boutique.
- `delivery_zones`, `reporting_screens` et `reporting_exports` préparent les vues de tournée, tableaux simplifiés et jobs d'export.

Toutes les tables métier ont RLS activée et aucune politique `anon` n'est ajoutée. Les comptes authentifiés ne lisent que leur boutique, sauf le catalogue fournisseur expressément partagé avec un revendeur relié. La réception crée le stock et le listing du revendeur sans partager ses commandes ni ses clients au fournisseur.

### Transitions autorisées

- Allocation : `BROUILLON -> EN_TRANSIT -> RECU`. Seul un gestionnaire fournisseur peut expédier ; seul un gestionnaire du revendeur peut réceptionner. Une répétition d'un clic est refusée par l'état et le verrou de ligne.
- Commande : `EN_ATTENTE -> PAYEE -> LIVREE`; `EN_ATTENTE -> ANNULEE`; `PAYEE -> ANNULEE`. L'annulation avant livraison remet les quantités et écrit un mouvement de retour. Une commande livrée ne peut pas être annulée par cette transition.

`create_order` décrémente le stock, crée les lignes et enregistre les mouvements dans la même transaction. La clé de requête rend les tentatives répétées idempotentes. `adjust_stock` refuse les quantités négatives et consigne chaque ajustement. L'expédition et la réception d'un lot mettent à jour le stock correspondant et son journal de mouvements.

## État d'avancement après Phase 2

1. **Phase 1 — socle données/sécurité :** migration Supabase écrite ; reste à la valider dans Supabase local, l'appliquer au projet cible et connecter le client Auth/RLS. Cette migration reste séparée du backend Express courant.
2. **Phase 2 — Stock/commandes (socle livré, variantes à terminer) :** fiche produit existante et codes uniques générés ; ajustements rapides +/−, journal des entrées/sorties, contrôle de stock à la création d'une commande, clé idempotente, transitions de statut et retour de stock sur annulation. L'interface de définition/modification des variantes et la décrémentation par variante restent à intégrer ; le flux actuel vend et réserve le stock agrégé du produit.
3. **Phase 3 — Réseau :** invitations fournisseur-revendeur, écran de lots, double confirmation et vue fournisseur synthétique par revendeur.
4. **Phase 4 — Logistique :** commandes confirmées regroupées par zone, vue tournée mobile et contrats d'intégration Live Cart Boss/Émarion. Ces intégrations demandent leurs API/contrats externes.
5. **Phase 5 — Reporting :** filtres et courbes lisibles, traitement asynchrone des exports, rapports programmés, alertes de réapprovisionnement et webhooks.

Le mode Live existant reste distinct et n'est pas remplacé par cette migration.
Le thème sombre par défaut, les micro-retours au-delà du stock/commande, la file de synchronisation hors-ligne et l'intégration TypeScript/Supabase restent à construire. La navigation se réduit à cinq onglets en bas sur petit écran.

## Plan de tests à exécuter avant production

| Scénario | Procédure | Résultat attendu |
|---|---|---|
| Courses concurrentes sur la dernière unité | Deux sessions authentifiées appellent `create_order` simultanément pour le même business/produit/variante avec stock égal à 1. | Une seule commande est créée, une seule vente est journalisée et le stock ne passe jamais sous zéro. |
| Idempotence commande après timeout | Répéter `create_order` avec la même `p_request_key`, y compris deux appels concurrents. | Les deux réponses retournent le même identifiant ; une seule commande et un seul décrément existent. |
| Double clic de réception | Appeler `receive_stock_allocation` deux fois sur le même lot. | Premier appel : `EN_TRANSIT -> RECU` et ajout du stock une fois. Second appel refusé sans mouvement ni stock supplémentaire. |
| Double validation envoi/réception | Tenter une réception avant expédition, ou un envoi par un utilisateur du revendeur. | Les deux opérations sont refusées et aucun stock ne change. |
| Isolation des revendeurs | Avec le JWT du revendeur A, lire produits, stock, commandes, mouvements et zones de B ; répéter avec les identifiants connus de B. | Aucun stock, mouvement, commande, client ou zone de B n'est visible ou modifiable. Le catalogue n'est visible que s'il est partagé par un lien actif. |
| Expédition supérieure au stock fournisseur | Préparer un lot dont la quantité dépasse le stock disponible et appeler `dispatch_stock_allocation`. | Transaction entièrement annulée ; lot reste `BROUILLON`, stock et journal inchangés. |
| Annulation de commande | Annuler une commande en attente ou payée, puis tenter une seconde annulation et l'annulation d'une commande livrée. | Première annulation restaure le stock une fois ; transitions répétées/interdites refusées. |
| Utilisateur anonyme | Appeler les tables et RPC avec le rôle `anon`. | Lecture et écriture refusées ; aucune donnée réelle accessible. |

## UX mobile de référence

Limiter la navigation principale à **Stock**, **Commandes**, **Réseau** et **Bilan** ; garder **Live** visible comme action principale. Les cartes donnent d'abord les quantités, ventes et montants essentiels. Vert = reçu/vendu, orange = faible/en transit, rouge = rupture/annulé. Ajouter une action de stock, réception ou commande en un geste principal, avec confirmation explicite pour les opérations irréversibles. La file hors-ligne, l'indicateur de synchronisation et la vibration restent à construire avec l'intégration client.
