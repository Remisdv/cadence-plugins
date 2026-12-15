import { describe, expect, it } from "vitest";
import {
  NO_FILTERS,
  answerAuthor,
  filterQuestions,
  knownClients,
  linksDiff,
  parseIssues,
  questionsContext,
  whoToAsk,
  type Question,
  type QuestionState,
} from "./questions";

function q(number: number, state: QuestionState, extra: Partial<Question> = {}): Question {
  return {
    number,
    text: `Question ${number}`,
    context: "",
    asked_by: { kind: "membre", name: "@remi" },
    asked_at: "2026-12-10",
    to: null,
    blocking: false,
    hypothesis: null,
    answer: null,
    reopened: false,
    discussion: [],
    links: {},
    state,
    state_label: state,
    ...extra,
  };
}

describe("questions", () => {
  const list = [
    q(1, "repondue", {
      answer: {
        text: "Oui, par virement",
        by: { kind: "client", name: "Mme Dupont" },
        at: "2026-12-11",
      },
    }),
    q(2, "a_valider", { to: "client" }),
    q(3, "ouverte", { blocking: true, to: "equipe" }),
    q(4, "a_revoir", {
      answer: { text: "Non", by: { kind: "client", name: "M. Martin" }, at: "2026-12-12" },
    }),
    q(5, "ouverte"),
  ];

  it("met les bloquantes puis les réponses à revoir en tête des questions à trancher", () => {
    expect(filterQuestions(list, NO_FILTERS).map((x) => x.number)).toEqual([3, 4, 5, 2]);
    expect(filterQuestions(list, { ...NO_FILTERS, tab: "repondues" }).map((x) => x.number)).toEqual(
      [1],
    );
    expect(filterQuestions(list, { ...NO_FILTERS, tab: "toutes" })).toHaveLength(5);
  });

  it("filtre par destinataire, bloquantes et texte (réponse comprise)", () => {
    expect(filterQuestions(list, { ...NO_FILTERS, to: "client" }).map((x) => x.number)).toEqual([
      2,
    ]);
    expect(
      filterQuestions(list, { ...NO_FILTERS, blockingOnly: true }).map((x) => x.number),
    ).toEqual([3]);
    expect(
      filterQuestions(list, { ...NO_FILTERS, tab: "toutes", query: "virement" }).map(
        (x) => x.number,
      ),
    ).toEqual([1]);
  });

  it("attribue la réponse à moi, au client ou à un membre", () => {
    expect(answerAuthor({ kind: "moi" }, "remi")).toEqual({ kind: "membre", name: "@remi" });
    expect(answerAuthor({ kind: "moi" }, null)).toBeNull();
    expect(answerAuthor({ kind: "client", name: " Mme Dupont " }, "remi")).toEqual({
      kind: "client",
      name: "Mme Dupont",
    });
    expect(answerAuthor({ kind: "client", name: "" }, "remi")).toBeNull();
    expect(answerAuthor({ kind: "membre", login: "@paul" }, null)).toEqual({
      kind: "membre",
      name: "@paul",
    });
  });

  it("sait à qui demander pourquoi", () => {
    expect(whoToAsk({ kind: "client", name: "Mme Dupont" })).toBe("Mme Dupont (client)");
    expect(whoToAsk({ kind: "ia", name: "Claude", requested_by: "@remi" })).toBe("@remi");
    expect(whoToAsk({ kind: "membre", name: "@paul" })).toBe("@paul");
  });

  it("calcule les liens ajoutés et retirés", () => {
    expect(parseIssues("#12, 14 #12 abc")).toEqual([12, 14]);
    expect(
      linksDiff({ issues: [1, 2], features: ["a"] }, { issues: [2, 3], features: ["a"] }),
    ).toEqual({
      add: { issues: [3] },
      remove: { issues: [1] },
    });
  });

  it("propose les noms déjà vus côté client et prépare le contexte de l'IA", () => {
    expect(knownClients(list)).toEqual(["M. Martin", "Mme Dupont"]);
    expect(questionsContext("o/r", 3)).toEqual({ type: "questions", repo: "o/r", question: 3 });
    expect(questionsContext("o/r", null, "  ")).toEqual({ type: "questions", repo: "o/r" });
  });
});
