// Deterministic demo: never invokes a service or modifies messages.
class ValidationError extends Error {
  constructor(code, detail, row) {
    super(detail);
    this.code = code;
    this.row = row;
  }
}

// Attribute a blocker to the environment named in the same clause. A status
// update about production must not turn a separate sandbox issue into P1.
function assessImpact(text) {
  const clauses = text.split(/[.!?;,\n]+|\b(?:pero|but|however|sin embargo)\b/);
  const production = /\b(production|produccion|live|go-live)\b/;
  const sandboxOnly = /\b((solo en|only in) (sandbox|staging)|(sandbox|staging) only)\b/;
  const blockage = /\b(blocked|blocking|blocker|bloquead[oa]s?|outage|unavailable|caid[ao]s?|5\d\d|no (se puede|puedo|podemos) (entrar|acceder)|cannot (log in|access))\b/;
  const incident = /\b(incident|incidencia|error|timeout|failed|failure|fallo)\b/;
  const negation = /\b(no hay (una )?(caida|incidencia|error)|sin caida|no (production )?outage|not blocked|no esta bloquead[oa])\b/g;
  const resolved = /\b(resolved|resuelt[oa]|solucionad[oa])\b/;
  let issue = false;
  let statusUpdate = false;
  for (const clause of clauses) {
    const active = clause.replace(negation, "").replace(/\b(not (yet )?resolved|no resuelt[oa])\b/g, "");
    if (active !== clause || resolved.test(active)) statusUpdate = true;
    if (resolved.test(active)) continue;
    const blocked = blockage.test(active);
    if (blocked && production.test(active) && !sandboxOnly.test(active)) {
      return { productionBlocker: true, issue: true };
    }
    if (blocked || incident.test(active)) issue = true;
  }
  return { productionBlocker: false, issue, statusUpdate };
}

function classify(rows) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 200) {
    throw new ValidationError("INVALID_BATCH", "Provide an array of 1–200 messages");
  }
  const normalized = value => value.toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  const topics = new Map(), ids = new Set();
  const clean = rows.map((row, i) => {
    const position = i + 1;
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new ValidationError("INVALID_ROW", "Expected a message object", position);
    }
    const {id, subject, body = ""} = row;
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,48}$/.test(id)) {
      throw new ValidationError("INVALID_ID", "Use 1–48 letters, digits, underscores or hyphens", position);
    }
    if (ids.has(id)) {
      throw new ValidationError("DUPLICATE_ID", "Message IDs must be unique within the batch", position);
    }
    if (typeof subject !== "string" || typeof body !== "string") {
      throw new ValidationError("INVALID_TEXT", "Subject and body must be strings", position);
    }
    // Count Unicode code points as JSON Schema does. Never silently truncate a report.
    if ([subject, body].some(value => value.length > 20000 || [...value].length > 10000)) {
      throw new ValidationError("TEXT_TOO_LONG", "Subject and body each allow 10000 characters", position);
    }
    ids.add(id);
    const text = normalized(subject) + "\n" + normalized(body);
    const topic = /webhook|callback/.test(text) && /signature|\bfirmas?\b|signing/.test(text) ? "webhook-signatures"
      : /sandbox|staging/.test(text) && /access|credential|acceso|credencial/.test(text) ? "sandbox-access"
      : /rate[ -]limits?|too many requests|demasiadas (solicitudes|peticiones)|\b429\b/.test(text) ? "rate-limits" : null;
    if (topic) topics.set(topic, 1 + (topics.get(topic) ?? 0));
    return {id,text,topic};
  });
  return clean.map(({ id, text, topic }) => {
    const impact = assessImpact(text);
    const newsletter = /\b(newsletter|digest|boletin|unsubscribe)\b/.test(text);
    const onboarding = /\b(onboarding|kickoff|kick-off|setup|incorporacion|arranque|alta)\b/.test(text);
    const fyi = /\b(fyi|informativo|informational|no reply is needed|solo para informar)\b/.test(text);

    function pick(priority, category, reason, draft = null) {
      return {
        id,
        action_needed: draft !== null,
        archive_recommended: false,
        review_required: true,
        faq_topic: topic,
        faq_occurrences: topic ? topics.get(topic) : 0,
        draft, priority, category, reason
      };
    }

    if (impact.productionBlocker) {
      return pick("P1", "client_issue",
        "Potential production blocker; verify the impact and assign an owner.",
        "Thanks for flagging this. Could you share a sanitized request ID, timestamp and impacted environment so we can investigate?");
    }
    if (impact.issue && !newsletter) {
      return pick("P2", "client_issue",
        "An issue is mentioned without a verified production blocker.",
        "Could you confirm the expected and actual behavior and share a sanitized request ID?");
    }
    if (topic && /\?|\b(how|como|documentation|docs|documentacion)\b/.test(text)) {
      const reason = topics.get(topic) > 1
        ? "Recurring topic in this batch; consider updating the documentation."
        : "Potential documentation gap; review before replying.";
      return pick("P2", "faq_candidate", reason,
        "Thanks for the question. We’ll confirm the recommended test procedure and point you to the relevant documentation.");
    }
    if (topic === "rate-limits" && !newsletter && !fyi && !impact.statusUpdate) {
      return pick("P2", "client_issue",
        "Potential throttling. Check the request rate and retry guidance.",
        "Could you share the affected environment, request rate and any Retry-After value? Please omit credentials.");
    }
    if (onboarding && !newsletter) {
      return pick("P2", "partner_request",
        "Potential onboarding or setup request.",
        "Thanks for reaching out. Could you share the intended use case and target environment so we can suggest the next steps?");
    }
    if (newsletter && !impact.issue && !onboarding) {
      return pick("P3", "newsletter", "Informational digest; no automatic archive action.");
    }
    if ((fyi || impact.statusUpdate) && !impact.issue) {
      return pick("P3", "fyi", "Informational update; no automatic action.");
    }
    return pick("P3", "unknown", "Insufficient context; leave for manual review.");
  });
}

export { classify, ValidationError };
