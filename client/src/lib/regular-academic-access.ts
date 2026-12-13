/** Offline capture is not server authorization. Explicit denials survive disconnect. */
export function isRegularTeacherOfflineEligible(isSchoolAdmin:boolean, roles:readonly string[]|undefined):boolean {
  return !isSchoolAdmin && Boolean(roles?.includes("teacher") && roles.every(role=>role==="teacher"||role==="guardian"));
}
export function allowOfflineCapture(eligible:boolean, lastServerDecision:boolean|null):boolean {
  return eligible && lastServerDecision!==false;
}
