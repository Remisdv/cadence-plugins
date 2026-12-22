/**
 * Architecture fonctionnelle simulée pour `pnpm dev` (hors de Cadence) : une plateforme de
 * commande en ligne d'un grossiste (espace client, back-office, API, stockage, ingestion), quatre
 * rôles, des pages, des fonctionnalités MoSCoW liées à des issues du dépôt simulé, des entités et
 * des flux. `?view=fonctionnel` ouvre la page ; `&vide` (ou l'autre dépôt) : pas encore de document
 * (état vide). Backlog simulé (`?view=backlog`) : éléments de quelques fonctionnalités, dont un
 * découpé en issues, et un élément libre.
 */
import type { Backlog, BacklogItem } from "./backlog";
import type { Fonctionnel, FFeature, LinkedIssue, TechService } from "./fonctionnel";

const REPO = "RemiSDV/cadence";

type Args = Record<string, unknown>;

const feature = (
  id: string,
  title: string,
  role: string | null,
  want: string,
  benefit: string,
  priority: FFeature["priority"],
  more: Partial<FFeature> = {},
): FFeature => ({
  id,
  title,
  role,
  want,
  benefit,
  priority,
  criteria: [],
  pages: [],
  access: role ? { [role]: "ecriture" } : {},
  issues: [],
  ...more,
});

function seed(): Fonctionnel {
  return {
    version: 1,
    roles: [
      {
        id: "client",
        name: "Client professionnel",
        description:
          "Restaurateur ou commerçant : commande, suit ses livraisons, paie ses factures.",
      },
      {
        id: "commercial",
        name: "Commercial",
        description: "Suit son portefeuille de clients et négocie leurs grilles tarifaires.",
      },
      {
        id: "operateur",
        name: "Opérateur logistique",
        description: "Prépare les commandes à l'entrepôt et les remet au transporteur.",
      },
      {
        id: "admin",
        name: "Administrateur",
        description: "Gère les comptes, le catalogue et les réglages du service.",
      },
    ],
    blocks: [
      {
        id: "espace-client",
        name: "Front espace client",
        description:
          "Le site où les clients professionnels commandent et suivent leurs livraisons.",
        color: "#3b82f6",
        services: ["web"],
        maquette: "ecrans-du-front",
        x: 0,
        y: 0,
        pages: [
          {
            id: "ec-connexion",
            name: "Connexion",
            kind: "ecran",
            description: "Identifiant, mot de passe, mot de passe oublié.",
            roles: ["client", "commercial"],
            links: ["ec-catalogue"],
          },
          {
            id: "ec-catalogue",
            name: "Catalogue",
            kind: "ecran",
            description: "Produits par rayon, prix du client, stock disponible, ajout au panier.",
            roles: ["client", "commercial"],
            links: ["ec-panier", "ec-commandes"],
          },
          {
            id: "ec-panier",
            name: "Panier",
            kind: "ecran",
            description: "Lignes, quantités, créneau de livraison, validation.",
            roles: ["client"],
            links: ["ec-commandes", "ec-catalogue"],
          },
          {
            id: "ec-commandes",
            name: "Mes commandes",
            kind: "ecran",
            description: "Commandes en cours et passées, statut, date de livraison, factures.",
            roles: ["client", "commercial"],
            links: ["ec-catalogue", "ec-compte"],
            maquette: "ecrans-du-front",
          },
          {
            id: "ec-compte",
            name: "Mon compte",
            kind: "ecran",
            description: "Coordonnées, adresses de livraison, utilisateurs de l'établissement.",
            roles: ["client"],
            links: ["ec-commandes"],
          },
        ],
        features: [
          feature(
            "ec-commander",
            "Passer une commande",
            "client",
            "commander les produits du catalogue à mes prix négociés",
            "me réapprovisionner sans appeler mon commercial",
            "must",
            {
              criteria: [
                "Prix de la grille du client affichés",
                "Stock disponible visible avant validation",
                "Mail de confirmation envoyé",
              ],
              pages: ["ec-catalogue", "ec-panier"],
              need: 19,
              need_note:
                "Cœur du besoin : commander seul, sans appeler son commercial (cahier des charges § 2.1).",
              access: { client: "ecriture", commercial: "lecture" },
              issues: [157],
            },
          ),
          feature(
            "ec-suivre",
            "Suivre mes commandes",
            "client",
            "voir l'état de chaque commande et sa date de livraison",
            "prévenir mon équipe en cuisine",
            "must",
            {
              criteria: ["Statut mis à jour à chaque étape", "Date de livraison prévue affichée"],
              pages: ["ec-commandes"],
              access: { client: "lecture", commercial: "lecture", admin: "lecture" },
              issues: [149, 156],
              need: 16,
              need_note:
                "Demandé à chaque atelier : savoir quand la commande arrive (réunion du 12/11).",
            },
          ),
          feature(
            "ec-factures",
            "Télécharger mes factures",
            "client",
            "télécharger mes factures en PDF",
            "les transmettre à mon comptable",
            "should",
            {
              pages: ["ec-commandes", "ec-compte"],
              access: { client: "lecture", admin: "lecture" },
            },
          ),
          feature(
            "ec-recommander",
            "Recommander en un clic",
            "client",
            "reprendre une commande passée",
            "gagner du temps sur mes commandes habituelles",
            "could",
            { pages: ["ec-commandes"] },
          ),
          feature(
            "ec-sso",
            "Se connecter avec le compte de l'entreprise",
            "client",
            "me connecter avec mon compte Microsoft",
            "ne pas retenir un mot de passe de plus",
            "wont",
            { pages: ["ec-connexion"] },
          ),
        ],
        entities: [
          {
            name: "Commande",
            fields: ["numéro", "date", "statut", "montant HT", "adresse de livraison"],
            description: "Ce que le client a commandé, une ligne par produit.",
          },
          { name: "Panier", fields: ["lignes", "créneau", "total HT"], description: "" },
        ],
      },
      {
        id: "back-office",
        name: "Back-office",
        description: "L'outil interne : préparation, clients, grilles tarifaires et catalogue.",
        color: "#a855f7",
        services: ["web"],
        x: 0,
        y: 340,
        pages: [
          {
            id: "bo-tableau",
            name: "Tableau de bord",
            kind: "ecran",
            description: "Commandes du jour, ruptures, chiffre d'affaires.",
            roles: ["admin", "commercial", "operateur"],
            links: ["bo-commandes", "bo-clients"],
          },
          {
            id: "bo-commandes",
            name: "Commandes",
            kind: "ecran",
            description: "Toutes les commandes, filtres par statut et par client.",
            roles: ["admin", "commercial", "operateur"],
            links: ["bo-preparation"],
          },
          {
            id: "bo-preparation",
            name: "Préparation",
            kind: "ecran",
            description: "Liste de préparation, colisage, bon de transport.",
            roles: ["operateur"],
            links: ["bo-commandes"],
          },
          {
            id: "bo-clients",
            name: "Clients et grilles tarifaires",
            kind: "ecran",
            description: "Fiches clients, remises négociées, utilisateurs.",
            roles: ["admin", "commercial"],
            links: [],
          },
        ],
        features: [
          feature(
            "bo-preparer",
            "Préparer et expédier une commande",
            "operateur",
            "préparer les commandes du jour dans l'ordre des tournées",
            "remettre les colis à l'heure au transporteur",
            "must",
            {
              criteria: ["Bon de préparation imprimable", "Statut « expédiée » envoyé au client"],
              pages: ["bo-commandes", "bo-preparation"],
              access: { operateur: "ecriture", admin: "lecture" },
              issues: [163],
              need: 18,
              need_note:
                "Sans bon de préparation, l'entrepôt ne peut pas expédier (cahier des charges § 4).",
            },
          ),
          feature(
            "bo-grilles",
            "Gérer les grilles tarifaires",
            "commercial",
            "fixer les remises de chaque client",
            "appliquer ce que j'ai négocié",
            "must",
            {
              pages: ["bo-clients"],
              access: { commercial: "ecriture", admin: "ecriture" },
            },
          ),
          feature(
            "bo-comptes",
            "Gérer les comptes clients",
            "admin",
            "créer, suspendre et rattacher les comptes clients",
            "contrôler qui commande",
            "should",
            { pages: ["bo-clients"], access: { admin: "ecriture", commercial: "lecture" } },
          ),
          feature(
            "bo-kpi",
            "Suivre le chiffre du jour",
            "admin",
            "voir le chiffre d'affaires et les ruptures du jour",
            "réagir avant la fin de journée",
            "could",
            {
              pages: ["bo-tableau"],
              access: { admin: "lecture", commercial: "lecture" },
              need: 7,
              need_note: "Souhaité par la direction, sans urgence (réunion du 26/11).",
            },
          ),
        ],
        entities: [
          {
            name: "Préparation",
            fields: ["commande", "préparateur", "colis", "transporteur"],
            description: "",
          },
          { name: "Grille tarifaire", fields: ["client", "remise", "validité"], description: "" },
        ],
      },
      {
        id: "api",
        name: "API",
        description: "Règles métier, droits et calcul des prix pour les deux fronts.",
        color: "#d97757",
        services: ["api"],
        x: 470,
        y: 170,
        pages: [
          {
            id: "api-securite",
            name: "Authentification et droits",
            kind: "backend",
            description: "Sessions, contrôle des droits de chaque rôle sur chaque route.",
            roles: [],
            links: [],
          },
          {
            id: "api-tarifs",
            name: "Moteur de prix",
            kind: "backend",
            description: "Grilles tarifaires, remises, arrondis.",
            roles: [],
            links: [],
          },
        ],
        features: [
          feature("api-auth", "Authentifier et contrôler les droits", null, "", "", "must", {
            criteria: ["Session de 8 h", "Droits de chaque rôle vérifiés côté serveur"],
            issues: [158],
            pages: ["api-securite"],
          }),
          feature("api-prix", "Calculer le prix client", null, "", "", "must", {
            criteria: ["Remise de la grille appliquée", "Prix arrondi au centime"],
            pages: ["api-tarifs"],
          }),
        ],
        entities: [
          { name: "Session", fields: ["utilisateur", "rôle", "expiration"], description: "" },
        ],
      },
      {
        id: "stockage",
        name: "Stockage des données",
        description: "Base des commandes, des clients et du catalogue ; factures archivées.",
        color: "#22a06b",
        services: ["db"],
        x: 940,
        y: 170,
        pages: [
          {
            id: "st-base",
            name: "Base commandes et clients",
            kind: "donnees",
            description:
              "Commandes, clients, grilles tarifaires et catalogue, sauvegardés chaque nuit.",
            roles: [],
            links: [],
          },
          {
            id: "st-archives",
            name: "Archives des factures",
            kind: "donnees",
            description: "PDF des factures, conservés dix ans.",
            roles: [],
            links: [],
          },
        ],
        features: [
          feature(
            "st-sauvegarde",
            "Sauvegarder chaque nuit",
            "admin",
            "une sauvegarde chiffrée chaque nuit",
            "restaurer le service en moins de 4 h",
            "must",
            { pages: ["st-base"] },
          ),
          feature("st-factures", "Conserver les factures dix ans", null, "", "", "must", {
            pages: ["st-archives", "st-base"],
          }),
        ],
        entities: [
          {
            name: "Produit",
            fields: ["référence", "libellé", "rayon", "prix de base", "stock"],
            description: "",
          },
          { name: "Client", fields: ["raison sociale", "SIRET", "grille"], description: "" },
          { name: "Facture", fields: ["numéro", "commande", "PDF"], description: "" },
        ],
      },
      {
        id: "ingestion",
        name: "Ingestion de données",
        description: "Imports réguliers depuis l'ERP du grossiste : catalogue et stocks.",
        color: "#e5a50a",
        services: [],
        x: 940,
        y: 470,
        pages: [],
        features: [
          feature(
            "in-catalogue",
            "Importer le catalogue de l'ERP",
            "admin",
            "que le catalogue soit repris de l'ERP chaque nuit",
            "ne rien ressaisir",
            "must",
          ),
          feature("in-stocks", "Mettre à jour les stocks", null, "", "", "should", {
            criteria: ["Toutes les 15 minutes", "Lignes invalides rejetées et signalées"],
          }),
        ],
        entities: [
          {
            name: "Fichier d'import",
            fields: ["source", "date", "lignes", "erreurs"],
            description: "",
          },
        ],
      },
    ],
    flows: [
      {
        from: "espace-client",
        to: "api",
        label: "Commandes et compte",
        data: ["Commande", "Panier"],
        both: true,
      },
      {
        from: "back-office",
        to: "api",
        label: "Gestion et préparation",
        data: ["Commande", "Préparation", "Grille tarifaire"],
        both: true,
      },
      {
        from: "api",
        to: "stockage",
        label: "Lecture / écriture",
        data: ["Commande", "Client", "Produit"],
        both: true,
      },
      {
        from: "ingestion",
        to: "stockage",
        label: "Catalogue et stocks",
        data: ["Produit"],
        both: false,
      },
    ],
  };
}

const item = (
  id: string,
  title: string,
  feature: string | null,
  more: Partial<BacklogItem> = {},
): BacklogItem => ({
  id,
  title,
  feature,
  role: null,
  details: "",
  criteria: [],
  priority: "should",
  state: "a-affiner",
  issues: [],
  ...more,
});

function seedBacklog(): Backlog {
  return {
    version: 1,
    items: [
      item("bl-admin-acces-clients", "Un admin doit avoir accès à la page Clients", "bo-comptes", {
        role: "admin",
        priority: "must",
        state: "pret",
        details: "Les commerciaux la voient en lecture seule ; les autres rôles n'y ont pas accès.",
        criteria: [
          "Un admin voit le menu « Clients »",
          "Un commercial voit la page sans bouton de modification",
          "Un client ou un opérateur reçoit une erreur 403",
        ],
      }),
      item("bl-suspendre-compte", "Un admin peut suspendre un compte client", "bo-comptes", {
        role: "admin",
        criteria: ["Le client suspendu ne peut plus se connecter"],
      }),
      item(
        "bl-bon-preparation",
        "L'opérateur imprime le bon de préparation d'une commande",
        "bo-preparer",
        {
          role: "operateur",
          priority: "must",
          state: "pret",
          issues: [156, 157],
        },
      ),
      item(
        "bl-suivi-statut",
        "Le client voit le statut et la date de livraison de sa commande",
        "ec-suivre",
        {
          role: "client",
          priority: "must",
          issues: [149],
        },
      ),
      item("bl-journal-acces", "Journaliser les accès refusés", null, {
        details: "Socle : utile à toutes les pages protégées.",
      }),
    ],
  };
}

export function fonctionnelTools(deps: {
  issue: (n: number) => LinkedIssue | null;
  services: () => TechService[];
}) {
  let doc: Fonctionnel | null = new URLSearchParams(location.search).has("vide") ? null : seed();
  let version = 1;
  const sha = () => version.toString(16).padStart(40, "f");
  const issuesOf = (f: Fonctionnel | null) => {
    const out: Record<string, LinkedIssue> = {};
    for (const n of f?.blocks.flatMap((b) => b.features.flatMap((x) => x.issues)) ?? []) {
      const i = deps.issue(n);
      if (i) out[String(n)] = i;
    }
    return out;
  };
  const response = (repo: unknown) => {
    const mine = repo === REPO;
    const f = mine ? doc : null;
    return {
      repo,
      branch: "main",
      path: "architecture/fonctionnel.json",
      markdown_path: "architecture/FONCTIONNEL.md",
      url: `https://github.com/${String(repo)}/blob/main/architecture/FONCTIONNEL.md`,
      exists: f !== null,
      sha: f ? sha() : null,
      fonctionnel: f,
      issues: issuesOf(f),
      services: mine ? deps.services() : [],
    };
  };
  let backlog: Backlog | null = new URLSearchParams(location.search).has("vide")
    ? null
    : seedBacklog();
  let backlogVersion = 1;
  const backlogSha = () => backlogVersion.toString(16).padStart(40, "e");
  const backlogResponse = (repo: unknown) => {
    const mine = repo === REPO;
    const b = mine ? backlog : null;
    const out: Record<string, LinkedIssue> = {};
    for (const n of b?.items.flatMap((x) => x.issues ?? []) ?? []) {
      const i = deps.issue(n);
      if (i) out[String(n)] = i;
    }
    const by: Record<string, number> = {};
    for (const x of b?.items ?? []) if (x.feature) by[x.feature] = (by[x.feature] ?? 0) + 1;
    const f = mine ? doc : null;
    return {
      repo,
      branch: "main",
      path: "architecture/backlog.json",
      url: `https://github.com/${String(repo)}/blob/main/architecture/BACKLOG.md`,
      exists: b !== null,
      sha: b ? backlogSha() : null,
      backlog: b ?? { version: 1, items: [] },
      issues: out,
      by_feature: by,
      features:
        f?.blocks.flatMap((bl) =>
          bl.features.map((x) => ({
            ...x,
            block: bl.id,
            block_name: bl.name,
          })),
        ) ?? [],
      roles: f?.roles.map((r) => ({ id: r.id, name: r.name })) ?? [],
    };
  };
  return {
    backlog_get: ({ repo }: Args) => backlogResponse(repo),
    backlog_save: ({ repo, sha: given, backlog: next }: Args) => {
      if (repo !== REPO) throw new Error("Dépôt de démonstration en lecture seule.");
      if (backlog && given !== backlogSha())
        throw new Error(
          "Le backlog a été modifié entre-temps (par un coéquipier ou une IA) : relisez-le avec backlog_get, refaites vos changements sur cette version, puis enregistrez avec son sha.",
        );
      const created = backlog === null;
      backlog = structuredClone(next as Backlog);
      backlogVersion++;
      return { repo, branch: "main", sha: backlogSha(), created, backlog };
    },
    backlog_link: ({ repo, item: id, add_issues, remove_issues }: Args) => {
      const x = backlog?.items.find((i) => i.id === id);
      if (!x) throw new Error(`Élément introuvable : « ${String(id)} ».`);
      x.issues = [...new Set([...(x.issues ?? []), ...((add_issues as number[]) ?? [])])]
        .filter((n) => !((remove_issues as number[]) ?? []).includes(n))
        .sort((p, q) => p - q);
      backlogVersion++;
      return { repo, sha: backlogSha(), item: x };
    },
    fonctionnel_get: ({ repo }: Args) => response(repo),
    fonctionnel_save: ({ repo, sha: given, fonctionnel }: Args) => {
      if (repo !== REPO) throw new Error("Dépôt de démonstration en lecture seule.");
      if (doc && given !== sha())
        throw new Error(
          "L'architecture fonctionnelle a été modifiée entre-temps (par un coéquipier ou une IA) : relisez-la avec fonctionnel_get, refaites vos changements sur cette version, puis enregistrez avec son sha.",
        );
      const next = fonctionnel as Fonctionnel;
      for (const fl of next.flows)
        if (!next.blocks.some((b) => b.id === fl.to) || !next.blocks.some((b) => b.id === fl.from))
          throw new Error(`Flux ${fl.from} → ${fl.to} : bloc inexistant.`);
      const created = doc === null;
      doc = structuredClone(next);
      version++;
      return { repo, branch: "main", sha: sha(), created, fonctionnel: doc };
    },
    fonctionnel_link: ({
      repo,
      feature: fid,
      add_issues,
      remove_issues,
      page,
      pages,
      block,
      maquette,
    }: Args) => {
      const screens = [page, ...((pages as string[]) ?? [])].filter(Boolean);
      if (!doc) throw new Error("Pas encore d'architecture fonctionnelle.");
      for (const b of doc.blocks) {
        for (const x of b.features)
          if (x.id === fid) {
            x.issues = [...new Set([...x.issues, ...((add_issues as number[]) ?? [])])]
              .filter((n) => !((remove_issues as number[]) ?? []).includes(n))
              .sort((p, q) => p - q);
          }
        if (b.id === block) b.maquette = (maquette as string) || null;
        for (const p of b.pages)
          if (screens.includes(p.id)) p.maquette = (maquette as string) || null;
      }
      version++;
      return { repo, sha: sha() };
    },
  };
}
