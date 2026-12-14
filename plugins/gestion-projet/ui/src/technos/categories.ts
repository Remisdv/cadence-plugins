import type { TechnoCategory } from "./logos.generated";

/** Catégories du catalogue de technos, dans l'ordre d'affichage. */
export const TECHNO_CATEGORIES: { id: TechnoCategory; label: string }[] = [
  { id: "front", label: "Front-end" },
  { id: "back", label: "Back-end" },
  { id: "langage", label: "Langages" },
  { id: "mobile", label: "Mobile & desktop" },
  { id: "database", label: "Bases de données" },
  { id: "data", label: "Data & analytics" },
  { id: "ia", label: "IA & ML" },
  { id: "messaging", label: "Messagerie & streaming" },
  { id: "cloud", label: "Cloud & hébergement" },
  { id: "conteneurs", label: "Conteneurs" },
  { id: "devops", label: "DevOps & CI" },
  { id: "observabilite", label: "Observabilité" },
  { id: "tests", label: "Tests & qualité" },
  { id: "securite", label: "Authentification & sécurité" },
  { id: "reseau", label: "Proxy & réseau" },
  { id: "cms", label: "CMS & e-commerce" },
  { id: "services", label: "Services tiers" },
  { id: "api", label: "API & protocoles" },
  { id: "outils", label: "Outils" },
];
