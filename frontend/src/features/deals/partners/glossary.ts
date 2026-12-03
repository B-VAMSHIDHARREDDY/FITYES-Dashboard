/**
 * German → English for the Asana partner projects.
 *
 * Asana content (fields, statuses, areas, sections, template tasks) is written in German. Both the real
 * synced data and the sample data use the same project templates, so one glossary translates both.
 * Anything not listed — partner names, addresses, free text typed in Asana — is shown as written.
 *
 * Keys are matched after trimming and collapsing whitespace (Asana names often carry stray spaces).
 * To translate a new Asana term, add one line here.
 */

const WORDS: Record<string, string> = {
  // ---- areas (field "Bereich") and project types (field "Art")
  "Dein Start": "Your start",
  Immobilie: "Property",
  "Finanzierung & Leasing": "Financing & leasing",
  Umbau: "Conversion",
  "Studio Daten": "Studio data",
  Eröffnung: "Opening",
  Livebetrieb: "Live operation",
  Info: "Info",
  "Aufgabe - Partner": "Task - partner",
  "Aufgabe FITYES": "Task FITYES",
  Startaufgabe: "Start task",
  Aufgabe: "Task",

  // ---- Status - Immobilie
  "Vorbereitung & Suche": "Preparation & search",
  "Gefundene Immobilie": "Property found",
  "Studio Übernahme": "Studio takeover",
  Angefragt: "Enquired",
  Besichtigung: "Viewing",
  "Besichtigung abgeschlossen": "Viewing completed",
  "Umbaukosten angefragt": "Conversion costs requested",
  "Vertrag in Verhandlung": "Contract under negotiation",
  "Vertragsentwurf erhalten": "Draft contract received",
  "Mietvertrag unter Vorbehalt unterschrieben": "Lease signed with reservation",
  "Mietvertrag unterschrieben": "Lease signed",
  "Immobilie Lost": "Property lost",
  Baustart: "Construction start",
  // ---- Status - Finanzierung & Leasing
  "Finanzierungsberatung gestartet": "Financing advice started",
  "Businessplan & Zahlenwerk in Erstellung": "Business plan & figures in progress",
  "Bei Bank und Geräteleasing eingereicht": "Submitted to bank & equipment leasing",
  "Finanzierung genehmigt": "Financing approved",
  Auszahlung: "Payout",
  // ---- Status - Umbau
  "Planung & Genehmigung": "Planning & permit",
  "Vorbereitung Geräteangebot & Grundriss": "Preparing equipment quote & floor plan",
  "Design & Konzept": "Design & concept",
  "Technik & Ausstattung": "Technology & fit-out",
  "Bauabnahme & Übergabe": "Building acceptance & handover",
  // ---- Status - Eröffnung
  "Studiobetrieb organisieren": "Organise studio operations",
  Vorverkauf: "Presale",
  "Endspurt vor der Eröffnung": "Final sprint before opening",
  Qualitätsmanagement: "Quality management",
  // ---- Status - Livebetrieb
  "Kampagnen (Zentrale)": "Campaigns (head office)",
  "Vertrieb & Mitgliedergewinnung": "Sales & member acquisition",
  "Mitgliederbindung & Community": "Member retention & community",
  "Betrieb & Wartung": "Operations & maintenance",
  "Reporting & Controlling": "Reporting & controlling",
  "Individuelle Aufgaben": "Individual tasks",
  // ---- Aktion nötig? / Status - Aufgabe / other options
  "Deine Aufgabe": "Your task",
  "Noch nicht begonnen": "Not started yet",
  "In Bearbeitung": "In progress",
  Freigegeben: "Approved",
  Unprofitabel: "Unprofitable",
  "In Partner-Projekt verschoben / Detailbewertung": "Moved to partner project / detailed assessment",
  "Fertig geschätzt": "Fully estimated",
  "erledigt & angerufen": "done & called",
  erledigt: "done",
  unterzeichnet: "signed",
  unterschrieben: "signed",
  ja: "yes",
  Ja: "Yes",
  nein: "no",
  Nein: "No",
  hoch: "high",
  mittel: "medium",
  niedrig: "low",
  Aktiv: "Active",

  // ---- field names
  Bereich: "Area",
  Art: "Type",
  "Aktion nötig?": "Action needed?",
  "Studio Adresse": "Studio address",
  "QM-Fläche": "Floor area (m²)",
  "Kaltmiete (mtl.)": "Base rent (monthly)",
  "Preis pro QM (Kaltmiete)": "Price per m² (base rent)",
  "Preis pro QM": "Price per m²",
  "Nebenkosten pro QM (mtl.)": "Service charges per m² (monthly)",
  "Nebenkosten pro QM": "Service charges per m²",
  "Mietpreis (+NK)": "Rent (incl. service charges)",
  "Finanzierungssumme (€)": "Financing amount (€)",
  "Gesamt Finanzierung": "Total financing",
  "Finanzierungsunterlagen (Link)": "Financing documents (link)",
  Finanzierung: "Financing",
  "Finanzierung-Status": "Financing status",
  Eigenkapital: "Equity",
  Umbaukosten: "Conversion costs",
  "Umbau-Status": "Conversion status",
  "Mietfreie Monate": "Rent-free months",
  "Tag der Eröffnung": "Opening day",
  Vorverkaufsbeginn: "Presale start",
  "Tag des Uploads": "Upload date",
  "Tag des Uploades": "Upload date",
  "Link zum Inserat": "Listing link",
  "Partner Name": "Partner name",
  "Partner Adresse": "Partner address",
  "E-Mail Partner": "Partner e-mail",
  "Telefonnummer des Partners": "Partner phone",
  "Analyse Standort": "Location analysis",
  "FITYES: Besichtigung": "FITYES: viewing",
  "Zeit von Fund bis zur Eröffnung": "Time from find to opening",
  "7min-Potential": "7-min potential",
  "10min-Potential": "10-min potential",
  "15min-Potential": "15-min potential",
  "Partner von": "Partner of",
  Aktivität: "Activity",
  "Wohnort des Partners": "Partner's home town",
  Bundesland: "Federal state",
  Ort: "Location",
  "Regional-Cluster": "Regional cluster",
  "Finanz-Stärke": "Financial strength",
  "Notiz Partner-Betreuer": "Partner manager note",
  "Notiz n. Anruf": "Note after call",
  "Kontakt nach Übernahme": "Contact after handover",
  "Anruf Immo-Berater": "Property advisor call",
  "CGN-Immo-Vereinbarung": "CGN property agreement",
  "FITYES- Immovereinbarung": "FITYES property agreement",
  "FITYES-Vereinbarung": "FITYES agreement",
  "1. freie Immobilie": "1st available property",
  "2. freie Immo": "2nd available property",
  "3. freie Immo": "3rd available property",
  "1.Entfernung": "1st distance",
  "2. Entfernung": "2nd distance",
  "3. Entfernung": "3rd distance",

  // ---- federal states
  Bayern: "Bavaria",
  Hessen: "Hesse",
  Sachsen: "Saxony",
  "Sachsen-Anhalt": "Saxony-Anhalt",
  Niedersachsen: "Lower Saxony",
  Thüringen: "Thuringia",
  "Mecklenburg-Vorpommern": "Mecklenburg-Western Pomerania",
  "Rheinland-Pfalz": "Rhineland-Palatinate",
  "Nordrhein-Westfalen": "North Rhine-Westphalia",

  // ---- regional clusters
  Nord: "North",
  "Nord-Ost": "North-East",
  Ost: "East",
  "Süd-Ost": "South-East",
  Süd: "South",
  "Süd-West": "South-West",
  West: "West",
  "Nord-West": "North-West",
  Mitte: "Central",

  // ---- sections
  "🚀 Dein Start": "🚀 Your start",
  "🚀 DEINE Aufgaben": "🚀 YOUR tasks",
  "🏠 Immobilien": "🏠 Properties",
  "🏠Immobilien": "🏠 Properties",
  Immobiliensuche: "Property search",
  "🏦 Finanzierung": "🏦 Financing",
  "✍️ Firmengründung": "✍️ Company formation",
  "🛠️ Vorbereitung": "🛠️ Preparation",
  "Phase 2: Gründung": "Phase 2: Formation",
  "🖥️ Studiosoftware": "🖥️ Studio software",
  "🏋️‍♂️ Gerätepark & Leasing": "🏋️‍♂️ Equipment & leasing",
  "📅 Studioplanung": "📅 Studio planning",
  "🚀 Vorverkauf": "🚀 Presale",
  "Vor der Eröffnung": "Before opening",
  "🎉 Eröffnung": "🎉 Opening",
  "📣 Marketing": "📣 Marketing",
  "✅ Qualitätsmanagement": "✅ Quality management",
  "📚 Weiterbildungen": "📚 Training",

  // ---- template tasks
  "Hier starten – So funktioniert ASANA! 🚀": "Start here – how ASANA works! 🚀",
  "Prozessübersicht & Meilensteine": "Process overview & milestones",
  "Kommunikationsregeln & Erreichbarkeit": "Communication rules & availability",
  "Partner-Profil vervollständigen": "Complete your partner profile",
  "Kick-off-Termin vereinbaren": "Schedule the kick-off meeting",
  "Inserat auf eBay Kleinanzeigen, Facebook & lokal schalten": "Post ads on eBay Kleinanzeigen, Facebook & locally",
  "Inserat auf eBay Kleinanzeigen,Facebook & Lokal schalten": "Post ads on eBay Kleinanzeigen, Facebook & locally",
  "Immobilie Extra-Turbo": "Property extra turbo",
  "Deine persönliche WhiteSpot-Liste": "Your personal WhiteSpot list",
  "FITYES – FairPlay & Gebietsschutz": "FITYES – fair play & territory protection",
  "FITYES - FairPlay & Gebietsschutz": "FITYES – fair play & territory protection",
  "Standort finden & bewerten": "Find & assess a location",
  "KI-Prompt zur Immobilien-Suche": "AI prompt for the property search",
  "Standort einreichen": "Submit a location",
  "Konkrete Ermittlung der Immobilien-Adresse (KI-Prompt)": "Find the exact property address (AI prompt)",
  "Individuelles Konzept für Vermieter/Makler + Mustertext": "Individual concept for landlord/agent + template text",
  "Fitnessstudio-Übernahme prüfen": "Check a gym takeover",
  "Fitnessstudio Übernahme": "Gym takeover",
  "Formular-Link für/nach Besichtigung": "Form link for/after the viewing",
  "Videos richtig aufnehmen": "How to record videos",
  "Vorbereitung Besichtigungstermin": "Prepare the viewing appointment",
  "Deckenhöhe/Statik-Check": "Ceiling height / structural check",
  "Vorab-Klärung Genehmigungsfähigkeit (Bebauungsplan/Gewerbegebiet)": "Pre-check permit eligibility (zoning plan / commercial area)",
  "Geräteplanung & Angebot beauftragen": "Commission equipment planning & quote",
  "Geräteplanung & Angebot bei Scottfit beauftragen": "Commission equipment planning & quote from Scottfit",
  "Kriterien zum Mietvertrag": "Lease criteria",
  "Rechtliche Prüfung des Mietvertrags": "Legal review of the lease",
  "Überblick finaler Mietkonditionen": "Overview of final lease terms",
  "Übergabeprotokoll bei Schlüsselübergabe": "Handover report at key handover",
  "Optional: Entwurfsplanung (task zu Priya-Board hinzufügen)": "Optional: draft design (add task to Priya's board)",
  Ausführungsplanung: "Detailed design",
  "Außenfassade | Grob | FITYES (STANDORTNAME)": "Exterior facade | rough | FITYES (LOCATION NAME)",
  "Mietvertragsverhandlung": "Lease negotiation",
  "Finanzierungsberatung starten": "Start financing advice",
  "Businessplan erstellen": "Create the business plan",
  "Rentabilitätsvorschau & Zahlenwerk": "Profitability forecast & figures",
  "Unterlagen bei Bank einreichen": "Submit documents to the bank",
  "Geräteleasing beantragen": "Apply for equipment leasing",
  "Finanzierungszusage ablegen": "File the financing approval",
  "Bauantrag / Nutzungsänderung": "Building permit / change of use",
  "Geräteangebot & Grundriss vorbereiten": "Prepare equipment quote & floor plan",
  "Design- & Farbkonzept": "Design & colour concept",
  "Lüftung, Elektro & Sanitär beauftragen": "Commission ventilation, electrics & plumbing",
  "Vorverkaufsstart planen": "Plan the presale launch",
  "Social-Media-Kampagne Vorverkauf": "Presale social media campaign",
  "Personal einstellen & schulen": "Hire & train staff",
  "Studiosoftware einrichten": "Set up the studio software",
  "Eröffnungsevent organisieren": "Organise the opening event",
  "Qualitäts-Check vor Eröffnung": "Quality check before opening",
  "Monatliche Kampagne übernehmen": "Run the monthly campaign",
  "Mitglieder-Reporting": "Member reporting",
  "Partner-Fragebogen ausfüllen": "Fill in the partner questionnaire",
  "Immobiliensuche starten (KI-Prompt)": "Start the property search (AI prompt)",
  "Konkrete Adresse ermitteln": "Find the exact address",
  "Finanzierungsgespräch vorbereiten": "Prepare the financing meeting",
  "Bankunterlagen zusammenstellen": "Put together the bank documents",
  "Rechtsform wählen & Gesellschaft gründen": "Choose a legal form & found the company",
  Gewerbeanmeldung: "Business registration",
  "Studiosoftware auswählen": "Choose studio software",
  "Gerätepark & Leasing planen": "Plan equipment & leasing",

  // ---- sample comments (Communications)
  "Bitte lade das Exposé hier hoch, dann prüfen wir die Fläche.": "Please upload the exposé here and we'll check the space.",
  "Ich habe beim Makler nachgefragt und warte auf Rückmeldung.": "I asked the agent and am waiting for a reply.",
  "Besichtigungstermin ist bestätigt. Bitte nimm Videos von allen Räumen auf.":
    "The viewing is confirmed. Please record videos of every room.",
  "Der Mietvertragsentwurf ist da – ich schicke ihn heute zur rechtlichen Prüfung.":
    "The draft lease is here – I'm sending it for legal review today.",
  "Kannst du die Unterlagen bis Freitag einreichen?": "Can you submit the documents by Friday?",
  "Danke! Ich habe die Aufgabe aktualisiert.": "Thanks! I've updated the task.",
  "Die Bank braucht noch die BWA und den Businessplan.": "The bank still needs the management accounts and the business plan.",
  "Lass uns das im nächsten Abstimmungs-Call besprechen.": "Let's discuss this in the next alignment call.",
  "Die Umbaukosten-Schätzung liegt vor, Details im Anhang.": "The conversion cost estimate is ready, details attached.",
  "Ich habe zwei neue Objekte gefunden, die Links schicke ich gleich.": "I found two new properties, I'll send the links shortly.",
  "Die Besichtigung lief gut, die Deckenhöhe passt.": "The viewing went well, the ceiling height works.",
  "Der Vermieter bietet drei mietfreie Monate an.": "The landlord is offering three rent-free months.",
  "Unterlagen sind hochgeladen.": "Documents are uploaded.",
  "Kurze Frage: Brauchen wir für die Fläche eine Nutzungsänderung?": "Quick question: do we need a change of use for the space?",
  "Ich bin nächste Woche im Urlaub, danach geht es weiter.": "I'm on holiday next week, we'll continue after that.",
  "Das Angebot für die Geräte ist angekommen.": "The equipment quote has arrived.",
  "Der Makler hat noch eine größere Fläche im selben Gebäude.": "The agent has a larger space in the same building.",

  // ---- template descriptions
  "Überblick über alle Phasen: Immobilie → Finanzierung → Umbau → Eröffnung → Livebetrieb.":
    "Overview of all phases: property → financing → conversion → opening → live operation.",
  "Nutze die Mustertexte aus dem Info-Ordner und schalte das Gesuch in mindestens drei Kanälen.":
    "Use the template texts from the info folder and post the search request in at least three channels.",
  "Die WhiteSpot-Liste zeigt Orte ohne Studio im 10-Minuten-Radius. Prüfe sie und markiere deine Favoriten.":
    "The WhiteSpot list shows places without a studio within a 10-minute radius. Check it and mark your favourites.",
  "Vorlage im Info-Ordner nutzen. Umsatzplanung bitte mit dem Partner-Betreuer abstimmen.":
    "Use the template in the info folder. Please agree the revenue plan with your partner manager.",
  [[
    "Willkommen bei FITYES! In diesem Projekt findest du alle Schritte bis zur Eröffnung deines Studios.",
    "",
    "So arbeiten wir zusammen:",
    "• Fragen zu einer Aufgabe? Kommentiere direkt in Asana und markiere deinen Partner-Betreuer.",
    "• Alle 7–10 Tage gibt es einen kurzen Abstimmungs-Call.",
    "• Wir antworten in der Regel innerhalb von 24 Stunden.",
  ].join("\n")]: [
    "Welcome to FITYES! This project holds every step up to the opening of your studio.",
    "",
    "How we work together:",
    "• Questions about a task? Comment directly in Asana and tag your partner manager.",
    "• Every 7–10 days there is a short alignment call.",
    "• We usually reply within 24 hours.",
  ].join("\n"),
};

/** Texts with variable parts (numbers, places). */
const PATTERNS: [RegExp, (...m: string[]) => string][] = [
  [/^Status - (.+)$/, (_, rest) => `Status - ${tr(rest)}`],
  [/^Objekt in (.+), (\d+) m², Kaltmiete (\d+) € \/ Monat\.$/, (_, city, qm, rent) => `Property in ${city}, ${qm} m², base rent €${rent} / month.`],
];

/** Normalised key: Asana names often carry stray / doubled spaces. Line breaks are kept (descriptions). */
const norm = (s: string) => s.replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
const LOOKUP = new Map(Object.entries(WORDS).map(([de, en]) => [norm(de), en]));

/** English for a German Asana text, or the text unchanged when it isn't in the glossary. */
export function tr(text: string): string {
  const key = norm(text);
  const hit = LOOKUP.get(key);
  if (hit !== undefined) return hit;
  for (const [re, fn] of PATTERNS) {
    const m = key.match(re);
    if (m) return fn(...m);
  }
  return text;
}
