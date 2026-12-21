import { test } from "node:test";
import assert from "node:assert/strict";
import { pendingSteps, previousSkipped, stepForProblem, viewFor, STEP_ORDER, type StepId } from "./setupRules.ts";

test("varios problemas do mesmo recurso viram UM passo, na ordem de execucao", () => {
  const steps = pendingSteps(["push", "locationPermission", "locationBackground", "accessibilityDead", "battery"]);
  assert.deepEqual(steps, ["accessibility", "battery", "location", "push"]);
});

test("a acessibilidade vem antes de tudo; a blindagem do fabricante por ultimo", () => {
  assert.equal(STEP_ORDER[0], "accessibility");
  assert.equal(STEP_ORDER[STEP_ORDER.length - 1], "oemShield");
  const todos = pendingSteps(["oemShield", "push", "deviceAdmin", "usageAccess", "accessibility", "overlay", "exactAlarm"]);
  assert.deepEqual(todos, ["accessibility", "usageAccess", "overlay", "deviceAdmin", "exactAlarm", "push", "oemShield"]);
});

test("hibernacao tambem e passo: 'Tudo pronto' com a home dizendo '1 item para resolver'", () => {
  assert.deepEqual(pendingSteps(["hibernation"]), ["hibernation"]);
});

test("'nao deu para medir', rede e avisos do antifurto nao viram passo", () => {
  assert.equal(stepForProblem("accessibilityUnknown"), null);
  assert.equal(stepForProblem("network"), null);
  assert.equal(stepForProblem("antifurtoLock"), null);
  assert.deepEqual(pendingSteps(["accessibilityUnknown", "network", "tripDelivery"]), []);
});

const ORDER: StepId[] = ["accessibility", "usageAccess", "overlay", "push"];

test("foco no primeiro pendente; posicao 'N de total' usa a lista fixada na abertura", () => {
  const v = viewFor(ORDER, ["usageAccess", "overlay", "push"], []);
  assert.equal(v.phase, "step");
  assert.equal(v.step, "usageAccess");
  assert.equal(v.position, 2);
  assert.equal(v.total, 4);
});

test("pular manda para o proximo; pular todos leva a revisao, sem perder nada", () => {
  let v = viewFor(ORDER, ["accessibility", "usageAccess"], ["accessibility"]);
  assert.equal(v.step, "usageAccess");
  v = viewFor(ORDER, ["accessibility", "usageAccess"], ["accessibility", "usageAccess"]);
  assert.equal(v.phase, "review");
  assert.deepEqual(v.skippedPending, ["accessibility", "usageAccess"]);
});

test("sem pendencia: concluido, mesmo que algo tenha sido pulado antes e resolvido depois", () => {
  const v = viewFor(ORDER, [], ["accessibility"]);
  assert.equal(v.phase, "done");
});

test("voltar a um passo pulado: o foco manual vence, mas so se ainda pendente", () => {
  const pend: StepId[] = ["accessibility", "usageAccess"];
  const skipped: StepId[] = ["accessibility"];
  assert.equal(viewFor(ORDER, pend, skipped, "accessibility").step, "accessibility");
  assert.equal(viewFor(ORDER, ["usageAccess"], skipped, "accessibility").step, "usageAccess");
});

test("Voltar so aparece quando ha um passo pulado antes do atual", () => {
  assert.equal(previousSkipped(ORDER, ["accessibility"], "usageAccess"), "accessibility");
  assert.equal(previousSkipped(ORDER, [], "usageAccess"), null);
  assert.equal(previousSkipped(ORDER, ["accessibility"], "accessibility"), null);
  assert.equal(previousSkipped(ORDER, ["usageAccess"], null), "usageAccess");
});

test("passo concedido (nao pendente) continua contando no total e na posicao", () => {
  const v = viewFor(ORDER, ["push"], []);
  assert.equal(v.position, 4);
  assert.equal(v.total, 4);
});
