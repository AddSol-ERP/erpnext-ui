// After-work approvals become actionable only after the recorded work is closed.
export function visibleApprovalRules(rules, workRecorded) {
  return rules.filter((rule) => !rule.approved_by && (rule.approval_point !== "After Work" || workRecorded));
}
