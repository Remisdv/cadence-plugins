import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "smol-toml";
import {
  addFlow,
  blockColor,
  blockStats,
  byPriority,
  featureProgress,
  featureRoles,
  incomingPages,
  issueProgress,
  featuresContext,
  maquetteContext,
  newBlock,
  newFeature,
  newPage,
  newRole,
  NO_OVERVIEW_FILTERS,
  nextAccess,
  overview,
  overviewStats,
  pageLayout,
  prepare,
  setPageKind,
  redactionContext,
  removeBlock,
  removePage,
  removeRole,
  setAccess,
  starterDoc,
  storyText,
  toggle,
  type Fonctionnel,
  type LinkedIssue,
} from "./fonctionnel";

function sample(): Fonctionnel {
  const doc = starterDoc();
  const client = doc.blocks[0]!;
  const bo = doc.blocks[1]!;
  client.pages = [
    {
      id: "accueil",
      name: "Accueil",
      kind: "ecran",
      description: "",
      roles: ["client"],
      links: ["commandes"],
    },
    {
      id: "commandes",
      name: "Mes commandes",
      kind: "ecran",
      description: "",
      roles: ["client"],
      links: ["suivi-bo"],
      maquette: "maquette-commandes",
    },
  ];
  bo.pages = [
    { id: "suivi-bo", name: "Suivi", kind: "ecran", description: "", roles: ["admin"], links: [] },
  ];
  client.features = [
    {
      ...newFeature(doc, "Suivre une commande", "client"),
      want: "voir où en est ma commande",
      benefit: "savoir quand elle arrive",
      priority: "must",
      pages: ["commandes"],
      issues: [12, 14],
    },
  ];
  return doc;
}

const issue = (number: number, state: "open" | "closed"): LinkedIssue => ({
  number,
  title: `#${number}`,
  state,
  status: state === "closed" ? "done" : "doing",
  url: "",
});

describe("architecture fonctionnelle : modèle", () => {
  it("écrit la user story", () => {
    const doc = sample();
    const x = doc.blocks[0]!.features[0]!;
    expect(storyText(doc, x)).toBe(
      "En tant que Client, je veux voir où en est ma commande afin de savoir quand elle arrive.",
    );
    expect(storyText(doc, { ...x, role: null, benefit: "" })).toBe(
      "Je veux voir où en est ma commande.",
    );
    expect(storyText(doc, { ...x, role: null, want: "", benefit: "" })).toBe("");
  });

  it("complète un document lu (champs absents)", () => {
    const doc = prepare({
      blocks: [{ id: "api", name: "API" } as never, { id: "b", name: "B", x: 5, y: 6 } as never],
    })!;
    expect(doc.roles).toEqual([]);
    expect(doc.flows).toEqual([]);
    expect(doc.blocks[0]).toMatchObject({ pages: [], features: [], entities: [], x: 0, y: 0 });
    expect(doc.blocks[1]).toMatchObject({ x: 5, y: 6 });
    expect(prepare(null)).toBeNull();
  });

  it("crée des identifiants uniques (pages et fonctionnalités partagent l'espace)", () => {
    const doc = sample();
    expect(newPage(doc, "Mes commandes").id).toBe("mes-commandes");
    expect(newPage(doc, "Commandes").id).toBe("commandes-2");
    expect(newFeature(doc, "Accueil").id).toBe("accueil-2");
    expect(newRole(doc, "Client").id).toBe("client-2");
    expect(newBlock(doc, "API", { x: 10.4, y: 3.6 })).toMatchObject({ id: "api-2", x: 10, y: 4 });
    // « En tant que » : le rôle a l'écriture dans la matrice.
    expect(newFeature(doc, "Payer", "client").access).toEqual({ client: "ecriture" });
  });

  it("parcourt la matrice des droits", () => {
    expect(nextAccess(undefined)).toBe("lecture");
    expect(nextAccess("lecture")).toBe("ecriture");
    expect(nextAccess("ecriture")).toBeUndefined();
    const x = newFeature(sample(), "Payer", "client");
    expect(setAccess(x, "admin", "lecture").access).toEqual({
      client: "ecriture",
      admin: "lecture",
    });
    expect(setAccess(x, "client", undefined).access).toEqual({});
    expect(toggle(["a", "b"], "a")).toEqual(["b"]);
    expect(toggle(["a"], "b")).toEqual(["a", "b"]);
  });

  it("nettoie les références quand on supprime", () => {
    const doc = sample();
    const noClient = removeRole(doc, "client");
    expect(noClient.roles.map((r) => r.id)).toEqual(["admin"]);
    expect(noClient.blocks[0]!.pages[0]!.roles).toEqual([]);
    expect(noClient.blocks[0]!.features[0]!.role).toBeNull();
    expect(noClient.blocks[0]!.features[0]!.access).toEqual({});

    const noPage = removePage(doc, "commandes");
    expect(noPage.blocks[0]!.pages.map((p) => p.id)).toEqual(["accueil"]);
    expect(noPage.blocks[0]!.pages[0]!.links).toEqual([]);
    expect(noPage.blocks[0]!.features[0]!.pages).toEqual([]);

    // Supprimer le back-office retire ses flux et les liens vers ses pages.
    const noBo = removeBlock(doc, "back-office");
    expect(noBo.blocks.map((b) => b.id)).not.toContain("back-office");
    expect(noBo.flows.some((f) => f.from === "back-office" || f.to === "back-office")).toBe(false);
    expect(noBo.blocks[0]!.pages[1]!.links).toEqual([]);
    expect(incomingPages(doc, "suivi-bo").map((p) => p.id)).toEqual(["commandes"]);
  });

  it("dispose le parcours des pages par profondeur de navigation", () => {
    const doc = sample();
    // accueil → commandes ; suivi-bo est dans un autre bloc (ignoré).
    expect(pageLayout(doc.blocks[0]!.pages, { x: 100, y: 10 })).toEqual({
      accueil: { x: 0, y: 0 },
      commandes: { x: 100, y: 0 },
    });
    // Boucle sans entrée : la première page non atteinte sert d'entrée.
    const loop = [
      { id: "a", name: "A", kind: "ecran" as const, description: "", roles: [], links: ["b"] },
      { id: "b", name: "B", kind: "ecran" as const, description: "", roles: [], links: ["a"] },
      { id: "c", name: "C", kind: "ecran" as const, description: "", roles: [], links: [] },
    ];
    expect(pageLayout(loop, { x: 100, y: 10 })).toEqual({
      a: { x: 0, y: 0 },
      b: { x: 100, y: 0 },
      c: { x: 0, y: 10 },
    });
  });

  it("relie les blocs sans doublon ni boucle", () => {
    const doc = sample();
    const n = doc.flows.length;
    expect(addFlow(doc, "api", "api").flows).toHaveLength(n);
    expect(addFlow(doc, "espace-client", "api").flows).toHaveLength(n);
    expect(addFlow(doc, "api", "inconnu").flows).toHaveLength(n);
    expect(addFlow(doc, "stockage", "back-office").flows[n]).toEqual({
      from: "stockage",
      to: "back-office",
      label: "",
      data: [],
      both: false,
    });
  });

  it("compte ce qu'il y a dans un bloc et l'avancement des issues liées", () => {
    const doc = sample();
    const issues = { "12": issue(12, "closed"), "14": issue(14, "open") };
    expect(blockStats(doc.blocks[0]!, issues)).toEqual({
      roles: 1,
      pages: 2,
      hidden: 0,
      features: 1,
      must: 1,
      maquettes: 1,
      issues: { total: 2, done: 1, known: 2 },
    });
    expect(issueProgress([12, 99], issues)).toEqual({ total: 2, done: 1, known: 1 });
    expect(byPriority(doc.blocks[0]!.features).map((g) => g.priority)).toEqual(["must"]);
  });

  it("colore les blocs : couleur choisie, sinon un token du thème", () => {
    const doc = sample();
    expect(blockColor(doc, { ...doc.blocks[0]!, color: "#123456" })).toBe("#123456");
    expect(blockColor(doc, doc.blocks[0]!)).toBe("var(--color-blue)");
    expect(blockColor(doc, doc.blocks[1]!)).toBe("var(--color-clay)");
  });
});

describe("architecture fonctionnelle : vue d'ensemble", () => {
  it("donne l'avancement d'une fonctionnalité d'après ses issues", () => {
    const x = sample().blocks[0]!.features[0]!;
    expect(featureProgress({ ...x, issues: [] }, {})).toBe("sans_issue");
    expect(featureProgress(x, {})).toBe("a_faire");
    expect(featureProgress(x, { "12": issue(12, "closed"), "14": issue(14, "open") })).toBe(
      "en_cours",
    );
    expect(featureProgress(x, { "12": issue(12, "closed"), "14": issue(14, "closed") })).toBe(
      "terminee",
    );
  });

  it("liste les rôles : l'acteur de la story d'abord, puis ceux qui ont un droit", () => {
    const x = {
      ...sample().blocks[0]!.features[0]!,
      access: { admin: "lecture" as const, client: "ecriture" as const },
    };
    expect(featureRoles(x)).toEqual([
      { id: "client", access: "ecriture", story: true },
      { id: "admin", access: "lecture", story: false },
    ]);
  });

  it("filtre par rôle, priorité, bloc et texte (pages comprises)", () => {
    const doc = sample();
    const bo = doc.blocks[1]!;
    bo.features = [
      { ...newFeature(doc, "Préparer", "admin"), priority: "could", pages: ["suivi-bo"] },
    ];
    const ids = (f: Parameters<typeof overview>[2]) =>
      overview(doc, {}, f).flatMap((g) =>
        g.sections.flatMap((s) => s.rows.map((r) => r.feature.title)),
      );
    expect(ids(NO_OVERVIEW_FILTERS)).toEqual(["Suivre une commande", "Préparer"]);
    expect(ids({ ...NO_OVERVIEW_FILTERS, role: "admin" })).toEqual(["Préparer"]);
    expect(ids({ ...NO_OVERVIEW_FILTERS, priority: "must" })).toEqual(["Suivre une commande"]);
    expect(ids({ ...NO_OVERVIEW_FILTERS, block: bo.id })).toEqual(["Préparer"]);
    expect(ids({ ...NO_OVERVIEW_FILTERS, query: "mes commandes" })).toEqual([
      "Suivre une commande",
    ]);
    expect(
      overview(doc, {}, NO_OVERVIEW_FILTERS)[0]!.sections.flatMap((x) => x.rows)[0]!.pages,
    ).toEqual(["Mes commandes"]);
    expect(overviewStats(doc, {})).toMatchObject({ features: 2, must: 1, linked: 1, done: 0 });
  });
});

describe("architecture fonctionnelle : sous-catégories", () => {
  it("lit un type absent comme un écran et crée des sous-catégories sans interface", () => {
    const doc = prepare({
      blocks: [{ id: "b", name: "B", pages: [{ id: "p", name: "P" }] }] as never,
    })!;
    expect(doc.blocks[0]!.pages[0]!.kind).toBe("ecran");
    const job = newPage(doc, "Import EDI", ["client"], "backend");
    expect(job).toMatchObject({ kind: "backend", roles: [], links: [] });
    expect(job.id).toBe("import-edi");
  });

  it("retire rôles, navigation et maquette d'une sous-catégorie qui n'est plus un écran", () => {
    const doc = sample();
    // accueil → commandes (maquette) ; commandes → suivi-bo.
    const next = setPageKind(doc, "commandes", "donnees");
    const commandes = next.blocks[0]!.pages[1]!;
    expect(commandes).toMatchObject({ kind: "donnees", roles: [], links: [], maquette: null });
    expect(next.blocks[0]!.pages[0]!.links).toEqual([]);
    expect(setPageKind(next, "commandes", "ecran").blocks[0]!.pages[1]!.kind).toBe("ecran");
  });

  it("range la vue d'ensemble par sous-catégorie, écrans d'abord, une fonctionnalité sous chacune", () => {
    const doc = sample();
    const client = doc.blocks[0]!;
    client.pages.push({ ...newPage(doc, "Calcul des délais", [], "backend") });
    const delais = client.pages[2]!.id;
    client.features = [
      { ...newFeature(doc, "Suivre", "client"), priority: "must", pages: ["commandes", delais] },
      { ...newFeature(doc, "Recalculer", null), pages: [delais] },
      { ...newFeature(doc, "Orpheline", null), pages: ["suivi-bo"] },
    ];
    const [group] = overview(doc, {}, NO_OVERVIEW_FILTERS);
    expect(group!.count).toBe(3);
    expect(
      group!.sections.map((s) => [s.page?.name ?? null, s.rows.map((r) => r.feature.title)]),
    ).toEqual([
      // Sans filtre, les sous-catégories encore vides sont là aussi (on les remplit d'ici).
      ["Accueil", []],
      ["Mes commandes", ["Suivre"]],
      ["Calcul des délais", ["Suivre", "Recalculer"]],
      [null, ["Orpheline"]],
    ]);
    expect(group!.sections[1]!.rows[0]!.also).toEqual(["Calcul des délais"]);
    expect(group!.sections[3]!.rows[0]!.also).toEqual(["Suivi"]);
    // Avec un filtre, seulement ce qui correspond.
    const [must] = overview(doc, {}, { ...NO_OVERVIEW_FILTERS, priority: "must" });
    expect(must!.sections.map((s) => s.page?.name ?? null)).toEqual([
      "Mes commandes",
      "Calcul des délais",
    ]);
    expect(overviewStats(doc, {})).toMatchObject({ pages: 3, hidden: 1 });
  });
});

describe("architecture fonctionnelle : actions IA", () => {
  const actions = () =>
    (
      parse(readFileSync(new URL("../../plugin.toml", import.meta.url), "utf8")) as {
        actions: { id: string; skill: string; context?: string }[];
      }
    ).actions;

  it("déclare les actions avec le contexte « fonctionnel » et leurs skills", () => {
    for (const id of ["rediger-backlog", "rediger-fonctionnel", "generer-maquette"]) {
      const action = actions().find((a) => a.id === id);
      expect(action, id).toMatchObject({ skill: id, context: "fonctionnel" });
      const skill = readFileSync(new URL(`../../skills/${id}/SKILL.md`, import.meta.url), "utf8");
      expect(skill).toMatch(new RegExp(`^---\\r?\\nname: ${id}\\r?\\n`));
    }
  });

  it("construit des contextes du type déclaré, sans champ vide", () => {
    expect(featuresContext("me/app")).toEqual({ type: "fonctionnel", repo: "me/app" });
    expect(featuresContext("me/app", "api", [])).toEqual({
      type: "fonctionnel",
      repo: "me/app",
      block: "api",
    });
    expect(featuresContext("me/app", null, ["a"])).toEqual({
      type: "fonctionnel",
      repo: "me/app",
      features: ["a"],
    });
    expect(redactionContext("me/app", "api")).toEqual({
      type: "fonctionnel",
      repo: "me/app",
      block: "api",
    });
    expect(maquetteContext("me/app", "api", "accueil")).toEqual({
      type: "fonctionnel",
      repo: "me/app",
      block: "api",
      page: "accueil",
    });
  });
});

describe("besoin client", () => {
  it("niveau, saisie et moyenne de bloc", async () => {
    const { blockNeed, needMeta, parseNeed } = await import("./fonctionnel");
    expect(needMeta(18).tone).toBe("green");
    expect(needMeta(5).label).toBe("Peu attendue");
    expect(parseNeed("14,4")).toBe(14);
    expect(parseNeed("25")).toBe(20);
    expect(parseNeed("")).toBeNull();
    expect(parseNeed("abc")).toBeNull();
    expect(
      blockNeed({
        features: [{ need: 12 }, { need: 17 }, { need: null }] as never,
      }),
    ).toBe(14.5);
    expect(blockNeed({ features: [] })).toBeNull();
  });
});
