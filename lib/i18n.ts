/** Text that guests see. The host's own screens are in English. */
const en = {
  pickTime: "Pick a time", pickNewTime: "Pick a new time", previousMonth: "Previous month", nextMonth: "Next month",
  gauge: "A longer bar means more open times that day.", loading: "Loading times…", loadFailed: "Couldn't load times.", tryAgain: "Try again",
  noTimes: "No open times this month.", seeNext: "See next month", timesIn: "Times shown in", openTimes: "Open times: {n}", seats: "Places left: {n}",
  zoneTime: "{zone} time", pickAnother: "Pick another time", yourName: "Your name", email: "Email", phone: "Phone number to call", optional: "(optional)",
  repeats: "How many times?", once: "Just once", week: "{n} times, every week", fortnight: "{n} times, every 2 weeks", month: "{n} times, every month",
  replaces: "This replaces your current time, {when}.", book: "Book this time", booking: "Booking…", request: "Ask for this time", pay: "Continue to payment, {price}",
  move: "Move booking", moving: "Moving…", failed: "Something went wrong. Try again.", offline: "Couldn't reach the server. Check your connection and try again.",
  booked: "You're booked", requested: "Request sent", requestedNote: "{host} has to accept before this is final.", moved: "Your booking has moved",
  allDates: "All dates", linkSoon: "Your meeting link will appear on the booking page.", addToCalendar: "Add to calendar", view: "View or change booking",
  when: "When", who: "Who", where: "Where", price: "Price", and: "{a} and {b}", moveTo: "Move to another time", cancelThis: "Cancel this booking",
  reason: "Reason (optional)", reasonHint: "The other person will see this.", cancelSeries: "Also cancel the later dates in this series", cancelButton: "Cancel booking",
  cancelled: "This booking is cancelled.", refunded: "Your payment has been refunded.", refundDue: "Your refund is on its way.", reasonIs: "Reason: {reason}",
  pending: "Waiting for {host} to accept.", unpaid: "This time is held for you until you pay.", processing: "Your payment is processing. We'll confirm the booking when it clears.",
  finishPaying: "Finish paying", giveUp: "Give up this time", bookAgain: "Book another time with {host}", notBooking: "{host} isn't taking bookings right now.",
  minutes: "{n} minutes", hour: "1 hour", hours: "{n} hours", mixed: "{h} h {m} min", videoCall: "Video call", onlineMeeting: "Online meeting", phoneCall: "Phone call",
  subjectCreated: "Booked: {title} with {name}", subjectRequested: "Requested: {title} with {name}", subjectMoved: "Moved: {title} with {name}",
  subjectCancelled: "Cancelled: {title} with {name}", subjectDeclined: "Declined: {title} with {name}", subjectReminder: "Reminder: {title} with {name}", subjectLink: "Meeting link: {title} with {name}",
  mailDeclined: "{host} can't make this time.", mailReminder: "Your meeting is coming up.", mailLink: "Your meeting link is ready.", withHost: "{title} with {name}", change: "Change or cancel: {url}",
  slot_taken: "That time was just taken. Pick another one.", dateTaken: "{date} isn't free. Pick another time or fewer dates.", unavailable: "Something isn't available right now. Try again in a few minutes.", not_found: "This booking can no longer be changed.", rate_limited: "Too many bookings from this network. Try again in an hour.", invalid: "Check the details and try again.",
};
type Text = typeof en;
export type TextKey = keyof Text;

const es: Text = {
  pickTime: "Elige una hora", pickNewTime: "Elige otra hora", previousMonth: "Mes anterior", nextMonth: "Mes siguiente",
  gauge: "Una barra más larga indica más horas libres ese día.", loading: "Cargando horas…", loadFailed: "No se pudieron cargar las horas.", tryAgain: "Reintentar",
  noTimes: "No hay horas libres este mes.", seeNext: "Ver el mes siguiente", timesIn: "Horas en", openTimes: "Horas libres: {n}", seats: "Plazas libres: {n}",
  zoneTime: "Hora de {zone}", pickAnother: "Elegir otra hora", yourName: "Tu nombre", email: "Correo electrónico", phone: "Teléfono al que llamar", optional: "(opcional)",
  repeats: "¿Cuántas veces?", once: "Solo una vez", week: "{n} veces, cada semana", fortnight: "{n} veces, cada 2 semanas", month: "{n} veces, cada mes",
  replaces: "Sustituye a tu hora actual, {when}.", book: "Reservar esta hora", booking: "Reservando…", request: "Solicitar esta hora", pay: "Continuar al pago, {price}",
  move: "Cambiar la reserva", moving: "Cambiando…", failed: "Algo ha fallado. Inténtalo de nuevo.", offline: "No se pudo conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.",
  booked: "Reserva confirmada", requested: "Solicitud enviada", requestedNote: "{host} tiene que aceptarla para que sea definitiva.", moved: "Tu reserva ha cambiado de hora",
  allDates: "Todas las fechas", linkSoon: "El enlace de la reunión aparecerá en la página de la reserva.", addToCalendar: "Añadir al calendario", view: "Ver o cambiar la reserva",
  when: "Cuándo", who: "Quién", where: "Dónde", price: "Precio", and: "{a} y {b}", moveTo: "Cambiar a otra hora", cancelThis: "Cancelar esta reserva",
  reason: "Motivo (opcional)", reasonHint: "La otra persona lo verá.", cancelSeries: "Cancelar también las fechas posteriores de esta serie", cancelButton: "Cancelar la reserva",
  cancelled: "Esta reserva está cancelada.", refunded: "Te hemos devuelto el pago.", refundDue: "Tu reembolso está en camino.", reasonIs: "Motivo: {reason}",
  pending: "Pendiente de que {host} acepte.", unpaid: "Te guardamos esta hora hasta que pagues.", processing: "Tu pago se está procesando. Confirmaremos la reserva cuando se complete.",
  finishPaying: "Terminar el pago", giveUp: "Renunciar a esta hora", bookAgain: "Reservar otra hora con {host}", notBooking: "{host} no acepta reservas en este momento.",
  minutes: "{n} minutos", hour: "1 hora", hours: "{n} horas", mixed: "{h} h {m} min", videoCall: "Videollamada", onlineMeeting: "Reunión en línea", phoneCall: "Llamada telefónica",
  subjectCreated: "Reservado: {title} con {name}", subjectRequested: "Solicitado: {title} con {name}", subjectMoved: "Nueva hora: {title} con {name}",
  subjectCancelled: "Cancelado: {title} con {name}", subjectDeclined: "Rechazado: {title} con {name}", subjectReminder: "Recordatorio: {title} con {name}", subjectLink: "Enlace de la reunión: {title} con {name}",
  mailDeclined: "{host} no puede a esa hora.", mailReminder: "Se acerca tu reunión.", mailLink: "El enlace de tu reunión está listo.", withHost: "{title} con {name}", change: "Cambiar o cancelar: {url}",
  slot_taken: "Alguien acaba de reservar esa hora. Elige otra.", dateTaken: "El {date} no está libre. Elige otra hora o menos fechas.", unavailable: "El servicio no está disponible ahora mismo. Inténtalo de nuevo en unos minutos.", not_found: "Esta reserva ya no se puede cambiar.", rate_limited: "Demasiadas reservas desde esta red. Inténtalo de nuevo en una hora.", invalid: "Revisa los datos e inténtalo de nuevo.",
};
const fr: Text = {
  pickTime: "Choisissez un horaire", pickNewTime: "Choisissez un nouvel horaire", previousMonth: "Mois précédent", nextMonth: "Mois suivant",
  gauge: "Plus la barre est longue, plus il y a d'horaires libres ce jour-là.", loading: "Chargement des horaires…", loadFailed: "Impossible de charger les horaires.", tryAgain: "Réessayer",
  noTimes: "Aucun horaire libre ce mois-ci.", seeNext: "Voir le mois suivant", timesIn: "Fuseau horaire", openTimes: "Horaires libres : {n}", seats: "Places restantes : {n}",
  zoneTime: "Heure de {zone}", pickAnother: "Choisir un autre horaire", yourName: "Votre nom", email: "E-mail", phone: "Numéro de téléphone à appeler", optional: "(facultatif)",
  repeats: "Combien de fois ?", once: "Une seule fois", week: "{n} fois, chaque semaine", fortnight: "{n} fois, toutes les 2 semaines", month: "{n} fois, chaque mois",
  replaces: "Cela remplace votre horaire actuel, {when}.", book: "Réserver cet horaire", booking: "Réservation…", request: "Demander cet horaire", pay: "Passer au paiement, {price}",
  move: "Déplacer la réservation", moving: "Déplacement…", failed: "Une erreur s'est produite. Réessayez.", offline: "Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.",
  booked: "C'est réservé", requested: "Demande envoyée", requestedNote: "{host} doit accepter pour que ce soit définitif.", moved: "Votre réservation a été déplacée",
  allDates: "Toutes les dates", linkSoon: "Le lien de la réunion apparaîtra sur la page de la réservation.", addToCalendar: "Ajouter au calendrier", view: "Voir ou modifier la réservation",
  when: "Quand", who: "Qui", where: "Où", price: "Prix", and: "{a} et {b}", moveTo: "Choisir un autre horaire", cancelThis: "Annuler cette réservation",
  reason: "Motif (facultatif)", reasonHint: "L'autre personne le verra.", cancelSeries: "Annuler aussi les dates suivantes de cette série", cancelButton: "Annuler la réservation",
  cancelled: "Cette réservation est annulée.", refunded: "Votre paiement a été remboursé.", refundDue: "Votre remboursement est en cours.", reasonIs: "Motif : {reason}",
  pending: "En attente de l'accord de {host}.", unpaid: "Cet horaire vous est réservé jusqu'au paiement.", processing: "Votre paiement est en cours. Nous confirmerons la réservation dès qu'il sera validé.",
  finishPaying: "Terminer le paiement", giveUp: "Renoncer à cet horaire", bookAgain: "Réserver un autre horaire avec {host}", notBooking: "{host} ne prend pas de réservations pour le moment.",
  minutes: "{n} minutes", hour: "1 heure", hours: "{n} heures", mixed: "{h} h {m} min", videoCall: "Appel vidéo", onlineMeeting: "Réunion en ligne", phoneCall: "Appel téléphonique",
  subjectCreated: "Réservé : {title} avec {name}", subjectRequested: "Demandé : {title} avec {name}", subjectMoved: "Déplacé : {title} avec {name}",
  subjectCancelled: "Annulé : {title} avec {name}", subjectDeclined: "Refusé : {title} avec {name}", subjectReminder: "Rappel : {title} avec {name}", subjectLink: "Lien de la réunion : {title} avec {name}",
  mailDeclined: "{host} n'est pas disponible à cet horaire.", mailReminder: "Votre réunion approche.", mailLink: "Le lien de votre réunion est prêt.", withHost: "{title} avec {name}", change: "Modifier ou annuler : {url}",
  slot_taken: "Cet horaire vient d'être pris. Choisissez-en un autre.", dateTaken: "Le {date} n'est pas libre. Choisissez un autre horaire ou moins de dates.", unavailable: "Le service est indisponible pour le moment. Réessayez dans quelques minutes.", not_found: "Cette réservation ne peut plus être modifiée.", rate_limited: "Trop de réservations depuis ce réseau. Réessayez dans une heure.", invalid: "Vérifiez les informations et réessayez.",
};
const de: Text = {
  pickTime: "Termin wählen", pickNewTime: "Neuen Termin wählen", previousMonth: "Voriger Monat", nextMonth: "Nächster Monat",
  gauge: "Je länger der Balken, desto mehr Zeiten sind an diesem Tag frei.", loading: "Zeiten werden geladen…", loadFailed: "Die Zeiten konnten nicht geladen werden.", tryAgain: "Erneut versuchen",
  noTimes: "In diesem Monat ist nichts frei.", seeNext: "Nächsten Monat ansehen", timesIn: "Zeitzone", openTimes: "Freie Zeiten: {n}", seats: "Freie Plätze: {n}",
  zoneTime: "Zeitzone {zone}", pickAnother: "Andere Zeit wählen", yourName: "Ihr Name", email: "E-Mail", phone: "Telefonnummer für den Anruf", optional: "(optional)",
  repeats: "Wie oft?", once: "Einmal", week: "{n}-mal, jede Woche", fortnight: "{n}-mal, alle 2 Wochen", month: "{n}-mal, jeden Monat",
  replaces: "Das ersetzt Ihren bisherigen Termin, {when}.", book: "Termin buchen", booking: "Wird gebucht…", request: "Termin anfragen", pay: "Weiter zur Zahlung, {price}",
  move: "Termin verschieben", moving: "Wird verschoben…", failed: "Etwas ist schiefgelaufen. Versuchen Sie es erneut.", offline: "Der Server ist nicht erreichbar. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut.",
  booked: "Ihr Termin ist gebucht", requested: "Anfrage gesendet", requestedNote: "{host} muss noch zustimmen.", moved: "Ihr Termin wurde verschoben",
  allDates: "Alle Termine", linkSoon: "Der Link zum Meeting erscheint auf der Terminseite.", addToCalendar: "Zum Kalender hinzufügen", view: "Termin ansehen oder ändern",
  when: "Wann", who: "Wer", where: "Wo", price: "Preis", and: "{a} und {b}", moveTo: "Auf andere Zeit verschieben", cancelThis: "Diesen Termin absagen",
  reason: "Grund (optional)", reasonHint: "Die andere Person sieht diesen Text.", cancelSeries: "Auch die späteren Termine dieser Reihe absagen", cancelButton: "Termin absagen",
  cancelled: "Dieser Termin ist abgesagt.", refunded: "Ihre Zahlung wurde erstattet.", refundDue: "Ihre Erstattung ist unterwegs.", reasonIs: "Grund: {reason}",
  pending: "{host} muss noch zustimmen.", unpaid: "Diese Zeit ist für Sie reserviert, bis Sie bezahlen.", processing: "Ihre Zahlung wird verarbeitet. Wir bestätigen den Termin, sobald sie eingegangen ist.",
  finishPaying: "Zahlung abschließen", giveUp: "Zeit freigeben", bookAgain: "Neuen Termin mit {host} buchen", notBooking: "{host} nimmt derzeit keine Buchungen an.",
  minutes: "{n} Minuten", hour: "1 Stunde", hours: "{n} Stunden", mixed: "{h} Std. {m} Min.", videoCall: "Videoanruf", onlineMeeting: "Online-Meeting", phoneCall: "Telefonat",
  subjectCreated: "Gebucht: {title} mit {name}", subjectRequested: "Angefragt: {title} mit {name}", subjectMoved: "Verschoben: {title} mit {name}",
  subjectCancelled: "Abgesagt: {title} mit {name}", subjectDeclined: "Abgelehnt: {title} mit {name}", subjectReminder: "Erinnerung: {title} mit {name}", subjectLink: "Meeting-Link: {title} mit {name}",
  mailDeclined: "{host} kann zu dieser Zeit nicht.", mailReminder: "Ihr Termin steht bevor.", mailLink: "Ihr Meeting-Link ist da.", withHost: "{title} mit {name}", change: "Ändern oder absagen: {url}",
  slot_taken: "Diese Zeit wurde gerade vergeben. Wählen Sie eine andere.", dateTaken: "Am {date} ist nicht frei. Wählen Sie eine andere Zeit oder weniger Termine.", unavailable: "Der Dienst ist gerade nicht verfügbar. Versuchen Sie es in ein paar Minuten erneut.", not_found: "Dieser Termin kann nicht mehr geändert werden.", rate_limited: "Zu viele Buchungen aus diesem Netzwerk. Versuchen Sie es in einer Stunde erneut.", invalid: "Prüfen Sie Ihre Angaben und versuchen Sie es erneut.",
};
const pt: Text = {
  pickTime: "Escolha um horário", pickNewTime: "Escolha um novo horário", previousMonth: "Mês anterior", nextMonth: "Próximo mês",
  gauge: "Uma barra mais longa indica mais horários livres nesse dia.", loading: "Carregando horários…", loadFailed: "Não foi possível carregar os horários.", tryAgain: "Tentar de novo",
  noTimes: "Não há horários livres neste mês.", seeNext: "Ver o próximo mês", timesIn: "Fuso horário", openTimes: "Horários livres: {n}", seats: "Vagas restantes: {n}",
  zoneTime: "Horário de {zone}", pickAnother: "Escolher outro horário", yourName: "Seu nome", email: "E-mail", phone: "Telefone para a ligação", optional: "(opcional)",
  repeats: "Quantas vezes?", once: "Só uma vez", week: "{n} vezes, toda semana", fortnight: "{n} vezes, a cada 2 semanas", month: "{n} vezes, todo mês",
  replaces: "Isso substitui seu horário atual, {when}.", book: "Reservar este horário", booking: "Reservando…", request: "Solicitar este horário", pay: "Ir para o pagamento, {price}",
  move: "Mudar a reserva", moving: "Mudando…", failed: "Algo deu errado. Tente de novo.", offline: "Não foi possível acessar o servidor. Verifique sua conexão e tente de novo.",
  booked: "Reserva confirmada", requested: "Solicitação enviada", requestedNote: "{host} precisa aceitar para confirmar.", moved: "Sua reserva mudou de horário",
  allDates: "Todas as datas", linkSoon: "O link da reunião vai aparecer na página da reserva.", addToCalendar: "Adicionar ao calendário", view: "Ver ou mudar a reserva",
  when: "Quando", who: "Quem", where: "Onde", price: "Preço", and: "{a} e {b}", moveTo: "Mudar para outro horário", cancelThis: "Cancelar esta reserva",
  reason: "Motivo (opcional)", reasonHint: "A outra pessoa vai ver isso.", cancelSeries: "Cancelar também as próximas datas desta série", cancelButton: "Cancelar a reserva",
  cancelled: "Esta reserva foi cancelada.", refunded: "Seu pagamento foi reembolsado.", refundDue: "Seu reembolso está a caminho.", reasonIs: "Motivo: {reason}",
  pending: "Aguardando {host} aceitar.", unpaid: "Este horário está guardado para você até o pagamento.", processing: "Seu pagamento está em processamento. Confirmaremos a reserva quando ele for concluído.",
  finishPaying: "Concluir o pagamento", giveUp: "Desistir deste horário", bookAgain: "Reservar outro horário com {host}", notBooking: "{host} não está aceitando reservas no momento.",
  minutes: "{n} minutos", hour: "1 hora", hours: "{n} horas", mixed: "{h} h {m} min", videoCall: "Chamada de vídeo", onlineMeeting: "Reunião on-line", phoneCall: "Ligação telefônica",
  subjectCreated: "Reservado: {title} com {name}", subjectRequested: "Solicitado: {title} com {name}", subjectMoved: "Novo horário: {title} com {name}",
  subjectCancelled: "Cancelado: {title} com {name}", subjectDeclined: "Recusado: {title} com {name}", subjectReminder: "Lembrete: {title} com {name}", subjectLink: "Link da reunião: {title} com {name}",
  mailDeclined: "{host} não pode nesse horário.", mailReminder: "Sua reunião está chegando.", mailLink: "O link da sua reunião está pronto.", withHost: "{title} com {name}", change: "Mudar ou cancelar: {url}",
  slot_taken: "Esse horário acabou de ser reservado. Escolha outro.", dateTaken: "{date} não está livre. Escolha outro horário ou menos datas.", unavailable: "O serviço não está disponível agora. Tente de novo em alguns minutos.", not_found: "Esta reserva não pode mais ser alterada.", rate_limited: "Muitas reservas a partir desta rede. Tente de novo em uma hora.", invalid: "Confira os dados e tente de novo.",
};

const texts = { en, es, fr, de, pt };
export type Locale = keyof typeof texts;
export const LOCALES = Object.keys(texts) as Locale[];
export const isLocale = (value: string): value is Locale => Object.hasOwn(texts, value);

export type Translate = (key: TextKey, values?: Record<string, string | number>) => string;
export const translator = (locale: string): Translate => {
  const text = texts[isLocale(locale) ? locale : "en"];
  return (key, values = {}) => text[key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));
};

/** An error from the booking API, in the guest's language. The API itself always answers in English. */
export function errorText(t: Translate, { code = "", date }: { code?: string; date?: string }) {
  if (date) return t("dateTaken", { date });
  return t(["slot_taken", "unavailable", "not_found", "rate_limited", "invalid"].includes(code) ? (code as TextKey) : "failed");
}

/** The best match for an Accept-Language header. */
export function matchLocale(header: string | null): Locale {
  const wanted = (header ?? "").split(",").map((part) => {
    const [tag = "", q] = part.trim().split(";q=");
    return { code: tag.slice(0, 2).toLowerCase(), q: q ? Number(q) : 1 };
  }).sort((a, b) => b.q - a.q);
  return (wanted.find((w) => isLocale(w.code))?.code as Locale | undefined) ?? "en";
}

export const lengthText = (n: number, t: Translate) =>
  n === 60 ? t("hour") : n % 60 === 0 ? t("hours", { n: n / 60 }) : n > 60 ? t("mixed", { h: Math.floor(n / 60), m: n % 60 }) : t("minutes", { n });

export const formatWhen = (ms: number, zone: string, locale = "en") =>
  `${new Intl.DateTimeFormat(locale, { timeZone: zone, dateStyle: "full", timeStyle: "short" }).format(ms)} (${zone.replaceAll("_", " ")})`;
