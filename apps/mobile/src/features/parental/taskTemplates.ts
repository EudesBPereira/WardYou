import type { Ionicons } from "@expo/vector-icons";
import { ALL_DAYS, WEEKDAYS_MON_FRI } from "./taskRecurrence";

/** Modelos prontos de tarefa (rotinas do dia a dia). Preenchem titulo, minutos
 *  sugeridos e a recorrencia com um toque; tudo continua editavel antes de criar.
 *
 *  `rewardMinutes` TEM que ser um dos presets do seletor de recompensa da tela
 *  (10/15/30/60) para o chip correspondente aparecer marcado. O titulo vem de
 *  `tasks.templates.<id>` (4 idiomas).
 *
 *  `recurringDays` (bitmask bit0 = seg ... bit6 = dom, 127 = todo dia) sugere a
 *  repeticao; sem ele o modelo e uma tarefa de uma vez so. */
export interface TaskTemplate {
  id: string;
  icon: keyof typeof Ionicons.glyphMap;
  rewardMinutes: number;
  recurringDays?: number;
}

export const TASK_TEMPLATES: readonly TaskTemplate[] = [
  { id: "makeBed", icon: "bed-outline", rewardMinutes: 10, recurringDays: ALL_DAYS },
  { id: "homework", icon: "book-outline", rewardMinutes: 30, recurringDays: WEEKDAYS_MON_FRI },
  { id: "read20", icon: "library-outline", rewardMinutes: 15, recurringDays: ALL_DAYS },
  { id: "brushTeeth", icon: "sparkles-outline", rewardMinutes: 10, recurringDays: ALL_DAYS },
  { id: "tidyToys", icon: "cube-outline", rewardMinutes: 10 },
  { id: "dishes", icon: "restaurant-outline", rewardMinutes: 15 },
  { id: "shower", icon: "water-outline", rewardMinutes: 10, recurringDays: ALL_DAYS },
  { id: "exercise", icon: "bicycle-outline", rewardMinutes: 30, recurringDays: 0b0001_0101 }, // seg, qua, sex
];
