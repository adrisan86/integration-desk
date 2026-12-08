// Deterministic demo: never invokes a service or modifies messages.
function classify(rows) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 200) {
    throw new Error("Provide an array of 1–200 messages");
  }
  const normalized = value => String(value ?? "").slice(0, 10000).toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  const topics = new Map(), ids = new Set();
  const clean = rows.map((row, i) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Invalid message at row " + (i + 1));
    const {id, subject, body = ""} = row;
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,48}$/.test(id) || ids.has(id)) throw new Error("IDs must be unique and contain only letters, numbers, underscores, or hyphens");
    if (typeof subject !== "string" || typeof body !== "string") throw new Error("Subject and body must be strings");
    ids.add(id);
    const s = normalized(subject);
    const text = s + " " + normalized(body);
    const topic = /webhook|callback/.test(text) && /signature|firm[aa]|signing/.test(text) ? "webhook-signatures"
      : /sandbox|staging/.test(text) && /access|credential|acceso/.test(text) ? "sandbox-access"
      : /rate.limit|too many requests|\b429\b/.test(text) ? "rate-limits" : null;
    if (topic) topics.set(topic, 1 + (topics.get(topic) ?? 0));
    return {id,s,text,topic};
  });
  const severity = {
    production: /\b(production|produccion|live|go-live)\b/,
    blocked: /\b(blocked|blocking|blocker|bloquead[oa]|outage|unavailable|caid[ao]|5\d\d)\b/,
    incident: /\b(incident|incidencia|error|timeout|failed|failure|fallo|5\d\d)\b/,
    onboarding: /\b(onboarding|kickoff|kick-off|setup|incorporacion|arranque|alta)\b/,
    newsletter: /\b(newsletter|digest|boletin|unsubscribe)\b/,
    fyi: /(^|\s)(fyi|informativo|informational|no reply is needed|solo para informar)(\b|\s)/
  };
  return clean.map(({id,s,text,topic}) => {
    const has=(k)=>severity[k].test(text);
    const base={id,action_needed:false,archive_recommended:false,review_required:true,faq_topic:topic,faq_occurrences:topic ? topics.get(topic) : 0,draft:null};
    const pick=(priority,category,reason,action_needed=false,draft=null)=>({...base,priority,category,reason,action_needed,draft});
    if (has("production") && has("blocked")) return pick("P1","client_issue","Potential production blocker; verify the impact and assign an owner.",true,"Thanks for flagging this. Could you share a sanitized request ID, timestamp and impacted environment so we can investigate?");
    if (has("incident") && !has("newsletter")) return pick("P2","client_issue","An issue is mentioned without a verified production blocker.",true,"Could you confirm the expected and actual behavior and share a sanitized request ID?");
    if (topic && /\?|how|como|documentation|docs|documentacion/.test(text)) return pick("P2","faq_candidate",topics.get(topic)>1?"Recurring topic in this batch; consider updating the documentation.":"Potential documentation gap; review before replying.",true,"Thanks for the question. We’ll confirm the recommended test procedure and point you to the relevant documentation.");
    if (has("onboarding") && !has("newsletter")) return pick("P2","partner_request","Potential onboarding or setup request.",true,"Thanks for reaching out. Could you share the intended use case and target environment so we can suggest the next steps?");
    if (has("newsletter") && !has("incident") && !has("blocked") && !has("onboarding")) return pick("P3","newsletter","Informational digest; no automatic archive action.");
    if (has("fyi") && !has("blocked")) return pick("P3","fyi","Informational update; no automatic action.");
    return pick("P3","unknown","Insufficient context; leave for manual review.");
  });
}

export { classify };
