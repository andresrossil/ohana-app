export const registrationUrl = "https://andresrossil.github.io/ohana-app/?auth=register";

export function invitationMessage(name: string, company: string, email: string) {
  return `¡Hola, ${name}!

He agregado tu correo electrónico para que puedas acceder al sistema administrativo de ${company}.

Ingresa al siguiente enlace:

${registrationUrl}

Selecciona la opción de registrarte y utiliza el siguiente correo electrónico:

${email}

Una vez que hayas completado tu registro, avísame para habilitar tus permisos de acceso.`;
}

export function whatsAppInvitation(message: string, phone: string) {
  const url = new URL(phone ? `https://wa.me/${phone.replace(/^\+/, "")}` : "https://wa.me/");
  url.searchParams.set("text", message);
  return url.href;
}
