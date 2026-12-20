import type { Ionicons } from "@expo/vector-icons";

/** Modelos prontos de tarefa (rotinas do dia a dia). Preenchem titulo e minutos
 *  sugeridos com um toque; ambos continuam editaveis antes de criar.
 *
 *  `rewardMinutes` TEM que ser um dos presets do seletor de recompensa da tela
 *  (10/15/30/60) para o chip correspondente aparecer marcado. O titulo vem de
 *  `tasks.templates.<id>` (4 idiomas). Nao muda o contrato da API: o que vai
 *  para o servidor e o mesmo `{ title, rewardMinutes }` de uma tarefa livre. */
export interface TaskTemplate {
  id: string;
  icon: keyof typeof Ionicons.glyphMap;
  rewardMinutes: number;
}

export const TASK_TEMPLATES: readonly TaskTemplate[] = [
  { id: "makeBed", icon: "bed-outline", rewardMinutes: 10 },
  { id: "homework", icon: "book-outline", rewardMinutes: 30 },
  { id: "read20", icon: "library-outline", rewardMinutes: 15 },
  { id: "brushTeeth", icon: "sparkles-outline", rewardMinutes: 10 },
  { id: "tidyToys", icon: "cube-outline", rewardMinutes: 10 },
  { id: "dishes", icon: "restaurant-outline", rewardMinutes: 15 },
  { id: "shower", icon: "water-outline", rewardMinutes: 10 },
  { id: "exercise", icon: "bicycle-outline", rewardMinutes: 30 },
];
