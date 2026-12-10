import {
  ACTION_LABELS,
  ENTITY_ACTION_LABELS,
  METRIC_FORMATS,
  OPERATOR_LABELS,
  isEntityAction,
  type RuleAction,
  type RuleCondition,
  type SuggestionAction,
} from "@ashniva/shared";

/** Human-readable condition value: CTR in %, ROAS as ×, money in currency. */
export function conditionValue(c: RuleCondition, currency: string) {
  if (c.metric === "ctr") return `${c.value}%`;
  if (c.metric === "roas") return `${c.value}×`;
  if (["spend", "cpc", "cpm", "cpa"].includes(c.metric)) return METRIC_FORMATS[c.metric]!.format(c.value, currency);
  return METRIC_FORMATS[c.metric]!.format(c.value, currency);
}

export function describeConditions(conditions: RuleCondition[], logic: "ALL" | "ANY", currency: string) {
  return conditions
    .map((c) => `${METRIC_FORMATS[c.metric]!.label} ${OPERATOR_LABELS[c.operator]} ${conditionValue(c, currency)}`)
    .join(logic === "ANY" ? " or " : " and ");
}

export function describeAction(a: RuleAction, currency: string) {
  const money = (v: number) => METRIC_FORMATS.spend!.format(v, currency);
  switch (a.type) {
    case "INCREASE_BUDGET":
      if (a.amount != null) return `Increase daily budget by ${money(a.amount)}`;
      return `Increase budget by ${a.percent}%${a.maxBudget ? ` (max ${money(a.maxBudget)})` : ""}`;
    case "DECREASE_BUDGET":
      if (a.amount != null) return `Decrease daily budget by ${money(a.amount)}`;
      return `Decrease budget by ${a.percent}%`;
    case "NOTIFY":
      return a.email ? "Notify the team by email" : "Notify the team";
    default:
      return ACTION_LABELS[a.type];
  }
}

/** A waiting suggestion's action: a campaign action, or pausing / resuming one ad or ad group. */
export function describeSuggestionAction(a: SuggestionAction, currency: string) {
  if (isEntityAction(a)) return `${ENTITY_ACTION_LABELS[a.type]} “${a.entityName}”`;
  return describeAction(a, currency);
}
