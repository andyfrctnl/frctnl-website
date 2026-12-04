const API_BASE =
  process.env.GHL_API_BASE || "https://services.leadconnectorhq.com";

type Lead = {
  name: string;
  email: string;
  phone: string;
  company?: string;
  service?: string;
  budget?: string;
  message: string;
};

async function ghl(path: string, body: unknown) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.GHL_PRIVATE_TOKEN}`,
      Version: "2021-07-28",
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `GoHighLevel ${path} responded ${res.status}: ${text.slice(0, 300)}`
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

// GoHighLevel expects E.164. Returns "" for anything too short to be a number.
function normalizePhone(raw: string) {
  const digits = raw.replace(/\D/g, "");
  if (raw.trim().startsWith("+")) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  return digits.length >= 8 ? `+${digits}` : "";
}

export async function sendLeadToGHL(lead: Lead) {
  const locationId = process.env.GHL_LOCATION_ID;
  if (!process.env.GHL_PRIVATE_TOKEN || !locationId) {
    console.warn("GoHighLevel is not configured; lead was only emailed.");
    return;
  }

  const [firstName, ...rest] = lead.name.trim().split(/\s+/);
  const contact = {
    locationId,
    firstName,
    lastName: rest.join(" ") || undefined,
    email: lead.email,
    companyName: lead.company || undefined,
    source: "FRCTNL website contact form",
  };

  const phone = normalizePhone(lead.phone);
  let phoneSaved = Boolean(phone);
  let upsert;
  try {
    upsert = await ghl("/contacts/upsert", {
      ...contact,
      phone: phone || undefined,
    });
  } catch (error) {
    // A rejected phone number shouldn't cost us the whole lead.
    if (!phone || !/phone/i.test(String(error))) throw error;
    upsert = await ghl("/contacts/upsert", contact);
    phoneSaved = false;
  }

  const contactId: string | undefined = upsert?.contact?.id;
  if (!contactId) throw new Error("GoHighLevel did not return a contact id");

  const note = [
    lead.service && `Service: ${lead.service}`,
    lead.budget && `Budget: ${lead.budget}`,
    !phoneSaved && `Phone (as typed): ${lead.phone}`,
    lead.message,
  ]
    .filter(Boolean)
    .join("\n");

  // Tags are added separately so an upsert never wipes existing ones.
  const results = await Promise.allSettled([
    ghl(`/contacts/${contactId}/tags`, { tags: ["website-contact"] }),
    ghl(`/contacts/${contactId}/notes`, { body: note }),
  ]);
  results.forEach((result) => {
    if (result.status === "rejected") console.error(result.reason);
  });
}
