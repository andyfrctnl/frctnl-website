import { Resend } from "resend";
import { sendLeadToGHL } from "@/lib/ghl";
import { site } from "@/lib/site";

export async function POST(request: Request) {
  const body = await request.json();
  const { name, email, phone, company, service, budget, message } =
    body as Record<string, string>;

  if (!name || !email || !phone || !message) {
    return Response.json(
      { error: "Name, email, phone, and message are required." },
      { status: 400 }
    );
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("RESEND_API_KEY is not set.");
    return Response.json(
      { error: "Email is not configured yet. Please try again later." },
      { status: 500 }
    );
  }

  const resend = new Resend(apiKey);

  const lines = [
    `Name: ${name}`,
    `Email: ${email}`,
    phone && `Phone: ${phone}`,
    company && `Company: ${company}`,
    service && `Service: ${service}`,
    budget && `Budget: ${budget}`,
    "",
    message,
  ].filter(Boolean);

  const { error } = await resend.emails.send({
    from: `${site.name} Website <website@frctnlusa.com>`,
    to: site.email,
    replyTo: email,
    subject: `New inquiry from ${name}`,
    text: lines.join("\n"),
  });

  if (error) {
    console.error("Resend error:", error);
    return Response.json(
      { error: "Failed to send message. Please try again later." },
      { status: 502 }
    );
  }

  // Best-effort CRM sync — a GoHighLevel hiccup shouldn't fail the whole
  // submission when the email already went out successfully.
  try {
    await sendLeadToGHL({
      name,
      email,
      phone,
      company,
      service,
      budget,
      message,
    });
  } catch (ghlError) {
    console.error("GoHighLevel sync error:", ghlError);
  }

  return Response.json({ ok: true });
}
