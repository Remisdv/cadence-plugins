/**
 * Schémas simulés pour `pnpm dev` (hors de Cadence) : un cas réel de grossiste alimentaire,
 * deux fronts, une API de 99 routes en 10 modules, une base de 44 tables en 10 domaines, un SSO
 * et un service d'e-mail, un scénario « Passer une commande » et quelques écarts avec le code.
 */
import type {
  ArchiClass,
  ArchiColumn,
  ArchiGroup,
  ArchiRoute,
  ArchiScreen,
  ArchiSequence,
  ArchiService,
  ArchiStatus,
  ArchiTable,
  ArchiLink,
} from "./domain";

const DOMAINS: [string, string][] = [
  ["auth", "Authentification"],
  ["clients", "Clients"],
  ["catalogue", "Catalogue"],
  ["tarifs", "Tarifs"],
  ["commandes", "Commandes"],
  ["livraisons", "Livraisons"],
  ["factures", "Facturation"],
  ["stocks", "Stocks"],
  ["notifs", "Notifications"],
  ["admin", "Administration"],
];
const groups = (ids: string[]): ArchiGroup[] =>
  DOMAINS.filter(([id]) => ids.includes(id)).map(([id, name]) => ({ id, name }));

/** `*` : prévu mais absent du code ; `+` : dans le code, hors du plan. */
const gap = (s: string): [string, ArchiStatus | undefined] =>
  s[0] === "*" ? [s.slice(1), "manque"] : s[0] === "+" ? [s.slice(1), "hors_plan"] : [s, undefined];

// Tables : « nom|champ,fk>table,… ».
const TABLE_SPECS: Record<string, string[]> = {
  auth: [
    "utilisateurs|email,nom,client_id>clients,actif",
    "sessions|utilisateur_id>utilisateurs,expire_le,ip",
    "roles|code,libelle",
    "utilisateur_roles|utilisateur_id>utilisateurs,role_id>roles",
    "jetons_reinit|utilisateur_id>utilisateurs,jeton,expire_le",
  ],
  clients: [
    "clients|nom,siret,condition_id>conditions_paiement",
    "etablissements|client_id>clients,nom,adresse_id>adresses",
    "contacts|client_id>clients,nom,email,telephone",
    "adresses|ligne1,code_postal,ville,lat,lng",
    "conditions_paiement|libelle,delai_jours",
  ],
  catalogue: [
    "produits|reference,nom,unite_id>unites,prix_base,actif",
    "categories|nom,parent_id>categories",
    "produit_categories|produit_id>produits,categorie_id>categories",
    "unites|code,libelle",
    "images_produit|produit_id>produits,url,ordre",
    "allergenes|code,libelle",
    "produit_allergenes|produit_id>produits,allergene_id>allergenes",
  ],
  tarifs: [
    "grilles_tarifaires|client_id>clients,nom,valable_du",
    "*lignes_grille|grille_id>grilles_tarifaires,produit_id>produits,prix",
    "remises|client_id>clients,taux,seuil",
    "promotions|produit_id>produits,taux,du,au",
  ],
  commandes: [
    "commandes|etablissement_id>etablissements,statut,livraison_le,total,+reference",
    "lignes_commande|commande_id>commandes,produit_id>produits,quantite,prix_unitaire",
    "paniers|utilisateur_id>utilisateurs,maj_le",
    "lignes_panier|panier_id>paniers,produit_id>produits,quantite",
    "statuts_commande|commande_id>commandes,statut,le",
    "commentaires_commande|commande_id>commandes,auteur_id>utilisateurs,texte",
  ],
  livraisons: [
    "tournees|date,vehicule_id>vehicules,chauffeur",
    "livraisons|tournee_id>tournees,commande_id>commandes,creneau_id>creneaux,statut",
    "creneaux|debut,fin,capacite",
    "vehicules|immatriculation,capacite",
  ],
  factures: [
    "factures|client_id>clients,numero,emise_le,total",
    "lignes_facture|facture_id>factures,commande_id>commandes,montant",
    "paiements|facture_id>factures,montant,moyen,le",
    "*avoirs|facture_id>factures,montant,motif",
  ],
  stocks: [
    "stocks|produit_id>produits,entrepot_id>entrepots,quantite",
    "mouvements_stock|produit_id>produits,quantite,motif,le",
    "entrepots|nom,adresse_id>adresses",
  ],
  notifs: [
    "notifications|utilisateur_id>utilisateurs,titre,lue",
    "modeles_email|code,sujet,corps",
    "preferences_notif|utilisateur_id>utilisateurs,canal,actif",
  ],
  admin: [
    "journaux_audit|utilisateur_id>utilisateurs,action,le",
    "parametres|cle,valeur",
    "+exports|type,statut,fichier",
  ],
};
const typeOf = (name: string) =>
  name.endsWith("_id")
    ? "uuid"
    : /_le$|^le$|^du$|^au$|date|debut|fin/.test(name)
      ? "timestamptz"
      : /prix|total|montant|taux|quantite|capacite|delai|ordre|seuil|lat|lng/.test(name)
        ? "numeric"
        : name === "actif" || name === "lue"
          ? "boolean"
          : "text";

const tables: ArchiTable[] = Object.entries(TABLE_SPECS).flatMap(([group, specs]) =>
  specs.map((spec) => {
    const [head, fields] = spec.split("|") as [string, string];
    const [name, status] = gap(head);
    const columns: ArchiColumn[] = [
      { name: "id", type: "uuid", pk: true },
      ...fields.split(",").map((f) => {
        const [raw, st] = gap(f);
        const [n, fk] = raw.split(">") as [string, string | undefined];
        return { name: n, type: typeOf(n), fk: fk ?? null, status: st };
      }),
    ];
    return { name, group, columns, status };
  }),
);
const firstTable = (g: string) => tables.find((t) => t.group === g)!.name;

const crud = (p: string, d = false) => [
  `GET ${p}`,
  `GET ${p}/:id`,
  `POST ${p}`,
  `PATCH ${p}/:id`,
  ...(d ? [`DELETE ${p}/:id`] : []),
];
const ROUTE_SPECS: Record<string, string[]> = {
  auth: [
    "POST /auth/sso",
    "POST /auth/login",
    "POST /auth/logout",
    "POST /auth/refresh",
    "GET /auth/moi",
    "POST /auth/mot-de-passe/oubli",
    "POST /auth/mot-de-passe/reinit",
    "GET /roles",
    "PUT /utilisateurs/:id/roles",
  ],
  clients: [
    ...crud("/clients", true),
    ...crud("/clients/:id/etablissements", true),
    "GET /clients/:id/contacts",
    "POST /clients/:id/contacts",
    "PATCH /contacts/:id",
    "DELETE /contacts/:id",
    "GET /clients/:id/historique",
  ],
  catalogue: [
    ...crud("/produits", true),
    "GET /catalogue",
    "GET /catalogue/recherche",
    ...crud("/categories"),
    "POST /produits/:id/images",
    "DELETE /produits/:id/images/:image",
    "GET /allergenes",
  ],
  tarifs: [
    ...crud("/grilles", true),
    "*PUT /grilles/:id/lignes",
    "*GET /tarifs/prix",
    "GET /remises",
    "POST /remises",
    "DELETE /remises/:id",
    "GET /promotions",
    "POST /promotions",
  ],
  commandes: [
    "GET /panier",
    "POST /panier/lignes",
    "PATCH /panier/lignes/:id",
    "DELETE /panier/lignes/:id",
    "GET /commandes",
    "GET /commandes/:id",
    "POST /commandes",
    "*PATCH /commandes/:id/statut",
    "POST /commandes/:id/annuler",
    "*POST /commandes/:id/recommander",
    "GET /commandes/:id/historique",
  ],
  livraisons: [
    ...crud("/tournees"),
    "GET /livraisons",
    "GET /livraisons/:id",
    "PATCH /livraisons/:id/statut",
    "GET /livraisons/:id/suivi",
    "GET /creneaux",
    "POST /creneaux/reserver",
  ],
  factures: [
    "GET /factures",
    "GET /factures/:id",
    "*GET /factures/:id.pdf",
    "*POST /factures/generer",
    "GET /paiements",
    "POST /paiements",
    "GET /paiements/:id",
    "*POST /avoirs",
    "*GET /avoirs/:id",
  ],
  stocks: [
    "GET /stocks",
    "GET /stocks/:produit",
    "POST /mouvements",
    "GET /mouvements",
    "GET /entrepots",
    "POST /entrepots",
  ],
  notifs: [
    "GET /notifications",
    "PATCH /notifications/:id/lue",
    "GET /modeles-email",
    "PUT /modeles-email/:code",
    "POST /modeles-email/:code/test",
    "GET /preferences",
    "PUT /preferences",
  ],
  admin: [
    "+GET /admin/stats",
    "GET /admin/audit",
    "GET /admin/parametres",
    "PUT /admin/parametres",
    "+POST /admin/exports",
    "+GET /admin/exports/:id",
  ],
};
/** Domaines de tables qu'utilise chaque module (au-delà du sien). */
const USES: Record<string, string[]> = {
  clients: ["auth"],
  tarifs: ["catalogue", "clients"],
  commandes: ["catalogue", "tarifs", "clients", "stocks"],
  livraisons: ["commandes", "clients"],
  factures: ["commandes", "clients"],
  stocks: ["catalogue"],
  notifs: ["auth"],
  admin: ["auth"],
};
/** Table du domaine que vise un chemin (`/panier/lignes` → `lignes_panier`). */
const tableFor = (group: string, path: string) => {
  const own = tables.filter((t) => t.group === group);
  const words = path.split("/").filter((w) => w && !w.startsWith(":"));
  return (
    own.find((t) => words.some((w) => t.name === w.replace(/-/g, "_"))) ??
    own.find((t) => words.some((w) => t.name.includes(w.replace(/-/g, "_").replace(/s$/, "")))) ??
    own[0]!
  ).name;
};
const routes: ArchiRoute[] = Object.entries(ROUTE_SPECS).flatMap(([group, specs]) =>
  specs.map((spec) => {
    const [s, status] = gap(spec);
    const [method, path] = s.split(" ") as [string, string];
    const writes = method !== "GET";
    const used = (USES[group] ?? []).filter((_, i) => writes || i === 0);
    return {
      method,
      path,
      group,
      tables: [tableFor(group, path), ...(path.split("/").length <= 3 ? used.map(firstTable) : [])],
      status,
    };
  }),
);

const pascal = (s: string) =>
  s
    .split("_")
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join("");
const classes: ArchiClass[] = DOMAINS.flatMap(([g]) => [
  {
    name: `${pascal(g)}Controller`,
    group: g,
    stereotype: "controller",
    uses: [`${pascal(g)}Service`],
  },
  {
    name: `${pascal(g)}Service`,
    group: g,
    stereotype: "service",
    methods: g === "commandes" ? ["creer(panier): Commande", "annuler(id)", "recommander(id)"] : [],
    uses: (USES[g] ?? []).map((u) => `${pascal(u)}Service`),
  },
]);

const SCREENS: Record<string, Record<string, [string, string[]][]>> = {
  front: {
    auth: [
      ["Connexion", ["POST /auth/sso", "POST /auth/login"]],
      ["Mot de passe oublié", ["POST /auth/mot-de-passe/oubli"]],
    ],
    catalogue: [
      ["Catalogue", ["GET /catalogue", "GET /tarifs/prix"]],
      ["Fiche produit", ["GET /produits/:id", "GET /promotions"]],
      ["Recherche", ["GET /catalogue/recherche"]],
    ],
    commandes: [
      ["Panier", ["GET /panier", "PATCH /panier/lignes/:id", "POST /commandes", "GET /remises"]],
      ["Mes commandes", ["GET /commandes"]],
      ["Détail commande", ["GET /commandes/:id", "POST /commandes/:id/recommander"]],
    ],
    factures: [["Mes factures", ["GET /factures", "GET /factures/:id.pdf"]]],
    clients: [
      ["Mon compte", ["GET /auth/moi", "PATCH /clients/:id"]],
      ["Mes établissements", ["GET /clients/:id/etablissements"]],
    ],
    livraisons: [["Suivi de livraison", ["GET /livraisons/:id/suivi"]]],
    notifs: [["Notifications", ["GET /notifications", "PATCH /notifications/:id/lue"]]],
  },
  bo: {
    commandes: [
      ["Commandes du jour", ["GET /commandes", "PATCH /commandes/:id/statut"]],
      ["Préparation", ["GET /commandes/:id", "GET /tournees"]],
    ],
    livraisons: [
      ["Tournées", ["GET /tournees", "POST /tournees"]],
      ["Créneaux", ["GET /creneaux"]],
    ],
    clients: [
      ["Clients", ["GET /clients"]],
      ["Fiche client", ["GET /clients/:id", "GET /clients/:id/historique"]],
    ],
    tarifs: [
      ["Grilles tarifaires", ["GET /grilles", "PUT /grilles/:id/lignes"]],
      ["Promotions", ["GET /promotions", "POST /promotions"]],
    ],
    catalogue: [
      ["Produits", ["GET /produits", "POST /produits"]],
      ["Catégories", ["GET /categories"]],
    ],
    stocks: [["Stocks", ["GET /stocks", "POST /mouvements"]]],
    factures: [
      ["Factures", ["GET /factures", "POST /factures/generer"]],
      ["Paiements", ["GET /paiements"]],
    ],
    admin: [
      ["Paramètres", ["GET /admin/parametres"]],
      ["Audit", ["GET /admin/audit"]],
      ["Statistiques", ["GET /admin/stats"]],
    ],
  },
};
const screensOf = (card: string): ArchiScreen[] =>
  Object.entries(SCREENS[card]!).flatMap(([group, list]) =>
    list.map(([name, calls]) => ({ name, group, calls })),
  );

const card = (
  s: Partial<ArchiService> & Pick<ArchiService, "id" | "name" | "kind">,
): ArchiService => ({
  tech: "",
  path: "",
  description: "",
  tree: [],
  rules: [],
  conventions: [],
  x: 0,
  y: 0,
  ...s,
});

/** Cartes du cas réel ; `api` reçoit ensuite l'arborescence du modèle NestJS. */
export const demoServices = (): ArchiService[] => [
  card({
    id: "front",
    name: "Front espace client",
    kind: "frontend",
    tech: "React 19",
    techno: "react",
    stack: ["vite"],
    path: "apps/web",
    description: "Espace des clients : catalogue, panier, commandes, factures.",
    groups: groups(Object.keys(SCREENS.front!)),
    screens: screensOf("front"),
    x: 0,
    y: 0,
  }),
  card({
    id: "bo",
    name: "Back-office",
    kind: "frontend",
    tech: "Vue 3",
    techno: "vuejs",
    path: "apps/bo",
    description: "Outil des équipes : préparation, tournées, tarifs.",
    groups: groups(Object.keys(SCREENS.bo!)),
    screens: [
      ...screensOf("bo"),
      { name: "Import Excel", group: "catalogue", calls: [], status: "hors_plan" },
    ],
    x: 0,
    y: 520,
  }),
  card({
    id: "api",
    name: "API commandes",
    kind: "backend",
    tech: "NestJS",
    techno: "nestjs",
    stack: ["typeorm", "jest", "swagger"],
    path: "apps/api",
    description: "API REST du métier, seule à parler à la base.",
    groups: groups(DOMAINS.map(([id]) => id)),
    routes,
    classes,
    x: 440,
    y: 0,
  }),
  card({
    id: "db",
    name: "Base de données",
    kind: "database",
    tech: "PostgreSQL 16",
    techno: "postgresql",
    description: "Base unique, une table par entité.",
    groups: groups(DOMAINS.map(([id]) => id)),
    tables,
    x: 980,
    y: 0,
  }),
  card({
    id: "sso",
    name: "Microsoft Entra",
    kind: "external",
    tech: "OAuth 2",
    techno: "azure",
    description: "Connexion des comptes Microsoft.",
    x: 440,
    y: 760,
  }),
  card({
    id: "mail",
    name: "Service e-mail",
    kind: "external",
    tech: "Brevo",
    techno: "brevo",
    description: "E-mails transactionnels.",
    x: 980,
    y: 760,
  }),
];

export const demoLinks: ArchiLink[] = [
  { from: "front", to: "api", label: "/api", kind: "rest", details: "HTTPS, JSON, jeton JWT" },
  { from: "bo", to: "api", label: "/api", kind: "rest", details: "HTTPS, JSON, jeton JWT" },
  { from: "api", to: "db", label: "", kind: "sql", details: "TypeORM, pool de 20 connexions" },
  { from: "api", to: "sso", label: "", kind: "oauth" },
  { from: "api", to: "mail", label: "", kind: "rest", details: "API Brevo", status: "manque" },
];

export const demoSequences: ArchiSequence[] = [
  {
    id: "passer-une-commande",
    name: "Passer une commande",
    description: "Du panier validé à l'e-mail de confirmation.",
    steps: [
      {
        from: "front",
        from_group: "commandes",
        to: "api",
        to_group: "commandes",
        label: "POST /commandes",
      },
      {
        from: "api",
        from_group: "commandes",
        to: "db",
        to_group: "tarifs",
        label: "SELECT prix (lignes_grille)",
      },
      {
        from: "api",
        from_group: "commandes",
        to: "db",
        to_group: "stocks",
        label: "UPDATE stocks",
      },
      {
        from: "api",
        from_group: "commandes",
        to: "db",
        to_group: "commandes",
        label: "INSERT commandes, lignes",
      },
      {
        from: "api",
        from_group: "notifs",
        to: "mail",
        label: "commande.confirmee",
        status: "manque",
      },
      {
        from: "api",
        from_group: "commandes",
        to: "front",
        to_group: "commandes",
        label: "201 { id, total }",
        back: true,
      },
    ],
  },
];
