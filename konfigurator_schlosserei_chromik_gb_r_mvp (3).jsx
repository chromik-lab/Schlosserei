import React, { useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { jsPDF } from "jspdf";

// -------------------------------------------------------------
// Schlosserei Chromik GbR – Angebots‑Konfigurator (Client‑MVP)
// -------------------------------------------------------------
// Erweiterungen v0.3: km‑Anfahrt, PDF‑Export, Rabatt/Teuerung, detaillierte
// Profilgrößen Geländer, RAL‑Farbauswahl, Terminwunsch fürs Aufmaß, Briefkopf.
// -------------------------------------------------------------

const PRICING_DEFAULTS = {
  stundenlohn: { meister: 69, geselle: 57 },
  montage: { proMeter: 60, mindest: 180 },
  anfahrt: { pauschalMin: 60, perKm: 1.2, freikm: 25 },
  gelo: {
    stahlLack: 280,
    stahlVZ: 330,
    edelstahl: 520,
    alu: 380,
    fuellung: { waagerecht: 0, senkrecht: 20, glas: 180, lochblech: 90 },
    pfosten: 65,
    ecke: 60,
    beschichtung: { roh: 0, verzinkt: 40, pulverbeschichtet: 65 },
    glasMaterial: { vsg88: 180, esg12: 140 },
    // Profilfaktoren multiplizieren den Basis‑lfm‑Preis (Material-/Fertigungsmehrbedarf)
    profilFaktorVierkant: {
      "40x40x3": 1.00,
      "50x50x3": 1.15,
      "60x40x3": 1.10,
      "60x60x3": 1.25,
    },
    profilFaktorRund: {
      "Ø42.4x2.0": 1.05,
      "Ø48.3x2.0": 1.12,
      "Ø33.7x2.0": 0.95,
    },
  },
  vordach: { tragwerkProM2: 320, glasProM2: 90, konsole: 150, ablauf: 70 },
  treppe: {
    grundrahmenProStufe: 150,
    stufen: { gitterrost: 65, blechRiffel: 85, holzBuche: 120 },
    laengentraegerAufpreis: 220,
    podest: 380,
    gelaenderProMeter: 240,
  },
  glas: { vsg88: 180, esg12: 140, bohrung: 12, kantePoliert: 25 },
  ral: {
    // Aufpreis je lfm zusätzlich zur Beschichtung, wenn Sonderton
    sondertonSetup: 80, // einmalig
    sondertonProM: 5, // €/lfm zusätzlich
  },
};

const EURO = (n) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(
    isFinite(n || 0) ? n : 0
  );

function number(v, fallback = 0) { const n = parseFloat(String(v).replace(",", ".")); return isFinite(n) ? n : fallback; }
function pfostenAnzahl(lfm) { if (!lfm || lfm <= 0) return 0; const innen = Math.max(0, Math.floor(lfm / 1.2) - 1); return Math.max(2, innen + 2); }
function encodeMailto({ to, subject, body }) { const s = encodeURIComponent(subject || ""); const b = encodeURIComponent(body || ""); return `mailto:${to}?subject=${s}&body=${b}`; }
function calcAnfahrt(distanceKm){ const d = number(distanceKm, 0); const { pauschalMin, perKm, freikm } = PRICING_DEFAULTS.anfahrt; const zuschlag = Math.max(0, d - freikm) * perKm; return pauschalMin + zuschlag; }

function Section({ title, children, hint }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <h3 className="text-lg font-semibold">{title}</h3>
        {hint && <Badge variant="secondary">{hint}</Badge>}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{children}</div>
    </div>
  );
}

export default function App() {
  const [active, setActive] = useState("gelaender");
  const [preisFaktorPct, setPreisFaktorPct] = useState(0); // Rabatt (negativ) / Teuerung (positiv)

  const [kunde, setKunde] = useState({
    name: "",
    email: "",
    telefon: "",
    adresse: "",
    entfernungKm: "",
    termin: "", // gewünschter Aufmaßtermin
    bemerkung: "",
    datenschutz: false,
  });

  // --- GELÄNDER ---
  const [g, setG] = useState({
    laenge: 4,
    hoehe: 1.0,
    material: "stahlVZ",
    fuellung: "waagerecht",
    profil: "vierkant",
    profilSize: "50x50x3", // neu: detaillierte Profilgröße
    ecken: 2,
    beschichtung: "pulverbeschichtet",
    glasTyp: "vsg88",
    ralFarbe: "RAL 7016 anthrazit",
    sonderton: false,
  });

  const geloCalc = useMemo(() => {
    const l = number(g.laenge, 0);
    const profilFaktor = g.profil === "vierkant" ? PRICING_DEFAULTS.gelo.profilFaktorVierkant[g.profilSize] || 1 : PRICING_DEFAULTS.gelo.profilFaktorRund[g.profilSize] || 1;
    const basis = PRICING_DEFAULTS.gelo[g.material] * l * profilFaktor;
    const fuell = PRICING_DEFAULTS.gelo.fuellung[g.fuellung] * l;
    const besch = PRICING_DEFAULTS.gelo.beschichtung[g.beschichtung] * l;
    const pf = pfostenAnzahl(l) * PRICING_DEFAULTS.gelo.pfosten;
    const ecken = number(g.ecken) * PRICING_DEFAULTS.gelo.ecke;

    let glasMat = 0;
    if (g.fuellung === "glas") {
      glasMat = l * number(g.hoehe, 1.0) * PRICING_DEFAULTS.gelo.glasMaterial[g.glasTyp];
    }

    // RAL Sonderton
    const ralSetup = g.sonderton ? PRICING_DEFAULTS.ral.sondertonSetup : 0;
    const ralProM = g.sonderton ? PRICING_DEFAULTS.ral.sondertonProM * l : 0;

    const materialSumme = basis + fuell + besch + pf + ecken + glasMat + ralSetup + ralProM;
    const montage = Math.max(PRICING_DEFAULTS.montage.mindest, l * PRICING_DEFAULTS.montage.proMeter);
    const anfahrt = calcAnfahrt(kunde.entfernungKm);
    const netto = materialSumme + montage + anfahrt;

    return {
      pfosten: pfostenAnzahl(l),
      positionen: { basis, fuell, besch, pf, ecken, glasMat, ralSetup, ralProM, montage, anfahrt },
      netto,
      brutto: netto * 1.19,
    };
  }, [g, kunde.entfernungKm]);

  // --- TREPPE ---
  const [t, setT] = useState({ stufen: 12, stufenArt: "gitterrost", laengentraeger: true, podest: false, gelaenderMeter: 0 });
  const treppeCalc = useMemo(() => {
    const stufen = Math.max(1, Math.floor(number(t.stufen, 0)));
    const grund = stufen * PRICING_DEFAULTS.treppe.grundrahmenProStufe;
    const stufenPreis = stufen * PRICING_DEFAULTS.treppe.stufen[t.stufenArt];
    const traeger = t.laengentraeger ? PRICING_DEFAULTS.treppe.laengentraegerAufpreis : 0;
    const podest = t.podest ? PRICING_DEFAULTS.treppe.podest : 0;
    const gelaender = number(t.gelaenderMeter, 0) * PRICING_DEFAULTS.treppe.gelaenderProMeter;
    const montage = Math.max(PRICING_DEFAULTS.montage.mindest, stufen * 20);
    const netto = grund + stufenPreis + traeger + podest + gelaender + montage + calcAnfahrt(kunde.entfernungKm);
    return { positionen: { grund, stufenPreis, traeger, podest, gelaender, montage, anfahrt: calcAnfahrt(kunde.entfernungKm) }, netto, brutto: netto * 1.19 };
  }, [t, kunde.entfernungKm]);

  // --- VORDACH ---
  const [v, setV] = useState({ breite: 2.0, tiefe: 1.0, konsolen: 2, ablauf: true });
  const vordachCalc = useMemo(() => {
    const m2 = Math.max(0, number(v.breite) * number(v.tiefe));
    const tragwerk = m2 * PRICING_DEFAULTS.vordach.tragwerkProM2;
    const glas = m2 * PRICING_DEFAULTS.vordach.glasProM2;
    const konsolen = Math.max(0, Math.floor(number(v.konsolen))) * PRICING_DEFAULTS.vordach.konsole;
    const ablauf = v.ablauf ? PRICING_DEFAULTS.vordach.ablauf : 0;
    const montage = Math.max(PRICING_DEFAULTS.montage.mindest, m2 * 80);
    const netto = tragwerk + glas + konsolen + ablauf + montage + calcAnfahrt(kunde.entfernungKm);
    return { m2, positionen: { tragwerk, glas, konsolen, ablauf, montage, anfahrt: calcAnfahrt(kunde.entfernungKm) }, netto, brutto: netto * 1.19 };
  }, [v, kunde.entfernungKm]);

  // --- GLAS ---
  const [gl, setGl] = useState({ m2: 2.4, typ: "vsg88", bohrungen: 0, kantenMeter: 0 });
  const glasCalc = useMemo(() => {
    const flaeche = Math.max(0, number(gl.m2));
    const grund = flaeche * PRICING_DEFAULTS.glas[gl.typ];
    const bohr = Math.max(0, Math.floor(number(gl.bohrungen))) * PRICING_DEFAULTS.glas.bohrung;
    const kante = Math.max(0, number(gl.kantenMeter)) * PRICING_DEFAULTS.glas.kantePoliert;
    const montage = 0;
    const netto = grund + bohr + kante + montage + calcAnfahrt(kunde.entfernungKm);
    return { positionen: { grund, bohr, kante, montage, anfahrt: calcAnfahrt(kunde.entfernungKm) }, netto, brutto: netto * 1.19 };
  }, [gl, kunde.entfernungKm]);

  const summary = useMemo(() => {
    const blocks = [];
    if (active === "gelaender") blocks.push({ titel: "Geländer", daten: g, kalk: geloCalc });
    if (active === "treppe") blocks.push({ titel: "Treppe", daten: t, kalk: treppeCalc });
    if (active === "vordach") blocks.push({ titel: "Vordach", daten: v, kalk: vordachCalc });
    if (active === "glas") blocks.push({ titel: "Glas", daten: gl, kalk: glasCalc });

    const netto = blocks.reduce((s, b) => s + (b.kalk?.netto || 0), 0);
    const adjFactor = 1 + number(preisFaktorPct) / 100;
    const nettoAdj = netto * adjFactor;
    const bruttoAdj = nettoAdj * 1.19;
    return { blocks, netto, nettoAdj, bruttoAdj, adjFactor };
  }, [active, g, t, v, gl, geloCalc, treppeCalc, vordachCalc, glasCalc, preisFaktorPct]);

  function jsonPayload() {
    return {
      zeitpunkt: new Date().toISOString(),
      kunde,
      auswahl: { aktiv: active, gelaender: g, treppe: t, vordach: v, glas: gl },
      preise: { netto: Math.round(summary.nettoAdj), brutto: Math.round(summary.bruttoAdj), faktorPct: number(preisFaktorPct) },
      hinweis:
        "Automatische, unverbindliche Richtpreis‑Schätzung. Endpreis nach Aufmaß, Statik/Normen (z. B. DIN 18065, DIN EN 1991, EN 1090) und technischer Prüfung durch Schlosserei Chromik GbR.",
    };
  }

  // Angebotsadresse (vom Kunden gewünscht)
  const KONTAKT_EMAIL = "raphael@schlosserei-chromik.de";

  function sendMailLink() {
    const to = KONTAKT_EMAIL;
    const subject = `Konfigurator‑Anfrage (${active}) – ${kunde.name || "Unbekannt"}`;
    const body = [
      "Guten Tag Schlosserei Chromik GbR,",
      "",
      "ich sende Ihnen meine Konfiguration inkl. CA‑Schätzkalkulation:",
      "",
      JSON.stringify(jsonPayload(), null, 2),
      "",
      `Name: ${kunde.name}`,
      `E‑Mail: ${kunde.email}`,
      `Telefon: ${kunde.telefon}`,
      `Adresse: ${kunde.adresse}`,
      `Entfernung: ${kunde.entfernungKm || 0} km`,
      `Wunschtermin Aufmaß: ${kunde.termin || "-"}`,
      "",
      "Bitte um Rückmeldung und kurzfristigen Vor-Ort-Termin zum Aufmaß.",
      "Viele Grüße",
      kunde.name || "",
    ].join("
");
    return encodeMailto({ to, subject, body });
  }

  function downloadJSON() {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(jsonPayload(), null, 2));
    const a = document.createElement("a");
    a.href = dataStr;
    a.download = `SchlossereiChromik_Konfiguration_${active}.json`;
    a.click();
  }

  function downloadPDF() {
    const doc = new jsPDF({ unit: "pt" });

    // Kopf / Briefkopf
    doc.setFillColor(240, 240, 240);
    doc.rect(0, 0, 595, 80, "F");
    doc.setFontSize(18);
    doc.text("Schlosserei Chromik GbR", 40, 35);
    doc.setFontSize(10);
    doc.text("Alles aus Metall – von funktional bis einzigartig", 40, 50);
    doc.text("raphael@schlosserei-chromik.de · www.schlosserei-chromik.de", 360, 25, { align: "right" });
    doc.text("Geislingen an der Steige · Tel. n.n.", 360, 40, { align: "right" });

    const line = (y, left, right) => { doc.text(left, 40, y); if (right) doc.text(right, 520, y, { align: "right" }); return y + 18; };
    let y = 100;
    doc.setFontSize(14);
    doc.text("Unverbindliche Richtpreisschätzung", 40, y); y += 14;
    doc.setFontSize(10);
    y = line(y + 10, `Datum: ${new Date().toLocaleDateString("de-DE")}`);
    y = line(y, `Kunde: ${kunde.name || "-"}`);
    y = line(y, `E-Mail: ${kunde.email || "-"}`);
    y = line(y, `Telefon: ${kunde.telefon || "-"}`);
    y = line(y, `Adresse: ${kunde.adresse || "-"}`);
    y = line(y, `Entfernung: ${kunde.entfernungKm || 0} km`);
    y = line(y, `Wunschtermin Aufmaß: ${kunde.termin || "-"}`);

    y += 10; doc.setFontSize(12); doc.text("Konfiguration", 40, y); y += 12; doc.setFontSize(10);

    const payload = jsonPayload();
    const block = payload.auswahl.aktiv;
    const kalk = summary.blocks[0]?.kalk || {};

    Object.entries(payload.auswahl[block] || {}).forEach(([k, v]) => {
      y = line(y, `${k}: ${v}`);
      if (y > 740) { doc.addPage(); y = 60; }
    });

    y += 10; doc.setFontSize(12); doc.text("Kalkulation", 40, y); y += 12; doc.setFontSize(10);
    Object.entries(kalk.positionen || {}).forEach(([k, v]) => { y = line(y, k, EURO(v)); if (y > 740) { doc.addPage(); y = 60; } });

    const adjPct = number(preisFaktorPct) || 0;
    const nettoAdj = (kalk.netto || 0) * (1 + adjPct / 100);
    y = line(y + 6, "Zwischensumme (netto)", EURO(kalk.netto || 0));
    if (adjPct !== 0) y = line(y, `Preisfaktor (${adjPct > 0 ? "+" : ""}${adjPct}%)`, EURO(nettoAdj - (kalk.netto || 0)));
    const bruttoAdj = nettoAdj * 1.19;
    y = line(y, "MwSt (19%)", EURO(nettoAdj * 0.19));
    y = line(y, "Gesamt (brutto)", EURO(bruttoAdj));

    y += 16; doc.setFontSize(9);
    doc.text("Hinweis: Automatische, unverbindliche Richtpreisschätzung. Endpreis nach Aufmaß, Normen (z.B. DIN 18065, EN 1090) und technischer Prüfung.", 40, y, { maxWidth: 520 });

    doc.save(`SchlossereiChromik_Angebot_${block}.pdf`);
  }

  // Hilfs‑Renderer für profilgrößen
  function ProfilSizeSelect() {
    const opts = g.profil === "vierkant" ? Object.keys(PRICING_DEFAULTS.gelo.profilFaktorVierkant) : Object.keys(PRICING_DEFAULTS.gelo.profilFaktorRund);
    return (
      <div>
        <Label>Profilgröße</Label>
        <Select value={g.profilSize} onValueChange={(v) => setG({ ...g, profilSize: v })}>
          <SelectTrigger><SelectValue placeholder="Profilgröße" /></SelectTrigger>
          <SelectContent>
            {opts.map((o) => (
              <SelectItem key={o} value={o}>{o}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-6xl mx-auto p-4 md:p-8 space-y-6">
        <header className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold">Schlosserei Chromik GbR – Konfigurator (MVP)</h1>
            <p className="text-sm text-gray-600">Schnelle, unverbindliche CA‑Richtpreise. Finales Angebot nach Aufmaß & technischer Prüfung.</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <Label className="text-xs">Preisfaktor (±%)</Label>
              <Input className="w-24" type="number" step="1" value={preisFaktorPct} onChange={(e)=>setPreisFaktorPct(e.target.value)} />
            </div>
            <Badge>Version 0.3</Badge>
            <Badge variant="secondary">Standalone (Client)</Badge>
          </div>
        </header>

        <Tabs value={active} onValueChange={setActive}>
          <TabsList className="grid grid-cols-4 w-full">
            <TabsTrigger value="gelaender">Geländer</TabsTrigger>
            <TabsTrigger value="treppe">Treppe</TabsTrigger>
            <TabsTrigger value="vordach">Vordach</TabsTrigger>
            <TabsTrigger value="glas">Glas</TabsTrigger>
          </TabsList>

          {/* GELÄNDER */}
          <TabsContent value="gelaender">
            <Card className="rounded-2xl shadow-sm">
              <CardContent className="p-4 md:p-6 space-y-6">
                <Section title="Grundparameter" hint="lfm‑basierte Kalkulation">
                  <div>
                    <Label>Länge (lfm)</Label>
                    <Input type="number" min="0" step="0.1" value={g.laenge} onChange={(e) => setG({ ...g, laenge: e.target.value })} />
                  </div>
                  <div>
                    <Label>Höhe (m)</Label>
                    <Input type="number" min="0.8" step="0.05" value={g.hoehe} onChange={(e) => setG({ ...g, hoehe: e.target.value })} />
                  </div>
                  <div>
                    <Label>Material</Label>
                    <Select value={g.material} onValueChange={(v) => setG({ ...g, material: v })}>
                      <SelectTrigger><SelectValue placeholder="Material" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="stahlLack">Stahl lackiert</SelectItem>
                        <SelectItem value="stahlVZ">Stahl verzinkt/pulverbeschichtet</SelectItem>
                        <SelectItem value="edelstahl">Edelstahl</SelectItem>
                        <SelectItem value="alu">Aluminium</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Füllung</Label>
                    <Select value={g.fuellung} onValueChange={(v) => setG({ ...g, fuellung: v })}>
                      <SelectTrigger><SelectValue placeholder="Füllung" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="waagerecht">Waagerecht</SelectItem>
                        <SelectItem value="senkrecht">Senkrecht</SelectItem>
                        <SelectItem value="glas">Glas</SelectItem>
                        <SelectItem value="lochblech">Lochblech</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Profil</Label>
                    <Select value={g.profil} onValueChange={(v) => setG({ ...g, profil: v, profilSize: v === "vierkant" ? "50x50x3" : "Ø42.4x2.0" })}>
                      <SelectTrigger><SelectValue placeholder="Profil" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="vierkant">Vierkantrohr</SelectItem>
                        <SelectItem value="rundrohr">Rundrohr</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <ProfilSizeSelect />
                  <div>
                    <Label>Ecken (Stk)</Label>
                    <Input type="number" min="0" step="1" value={g.ecken} onChange={(e) => setG({ ...g, ecken: e.target.value })} />
                  </div>
                  {g.fuellung === "glas" && (
                    <div>
                      <Label>Glas (Typ)</Label>
                      <Select value={g.glasTyp} onValueChange={(v) => setG({ ...g, glasTyp: v })}>
                        <SelectTrigger><SelectValue placeholder="Glas" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="vsg88">VSG 8.8</SelectItem>
                          <SelectItem value="esg12">ESG 12 mm</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  <div>
                    <Label>Oberfläche</Label>
                    <Select value={g.beschichtung} onValueChange={(v) => setG({ ...g, beschichtung: v })}>
                      <SelectTrigger><SelectValue placeholder="Oberfläche" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="roh">Rohstahl</SelectItem>
                        <SelectItem value="verzinkt">Verzinkt</SelectItem>
                        <SelectItem value="pulverbeschichtet">Pulverbeschichtet</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>RAL-Farbe</Label>
                    <Select value={g.ralFarbe} onValueChange={(v) => setG({ ...g, ralFarbe: v })}>
                      <SelectTrigger><SelectValue placeholder="RAL" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="RAL 7016 anthrazit">RAL 7016 anthrazit</SelectItem>
                        <SelectItem value="RAL 7015 schiefergrau">RAL 7015 schiefergrau</SelectItem>
                        <SelectItem value="RAL 9007 graualuminium">RAL 9007 graualuminium</SelectItem>
                        <SelectItem value="RAL 9005 tiefschwarz">RAL 9005 tiefschwarz</SelectItem>
                        <SelectItem value="RAL 9016 verkehrsweiß">RAL 9016 verkehrsweiß</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <Checkbox id="sonderton" checked={g.sonderton} onCheckedChange={(c)=>setG({ ...g, sonderton: Boolean(c) })} />
                    <Label htmlFor="sonderton">Sonderton (Aufpreis)</Label>
                  </div>
                </Section>

                <div className="border-t pt-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                  <div className="space-y-1">
                    <div className="font-semibold">Positionsübersicht</div>
                    <ul className="list-disc ml-5">
                      <li>Basis (inkl. Profilfaktor): {EURO(geloCalc.positionen.basis)}</li>
                      <li>Füllung: {EURO(geloCalc.positionen.fuell)}</li>
                      <li>Oberfläche: {EURO(geloCalc.positionen.besch)}</li>
                      <li>Pfosten ({geloCalc.pfosten} Stk): {EURO(geloCalc.positionen.pf)}</li>
                      {g.ecken > 0 && <li>Ecken: {EURO(geloCalc.positionen.ecken)}</li>}
                      {g.fuellung === "glas" && <li>Glasmaterial: {EURO(geloCalc.positionen.glasMat)}</li>}
                      {g.sonderton && <li>RAL‑Sonderton Setup: {EURO(geloCalc.positionen.ralSetup)}; Zuschlag je lfm: {EURO(geloCalc.positionen.ralProM)}</li>}
                    </ul>
                  </div>
                  <div className="space-y-1">
                    <div className="font-semibold">Leistung vor Ort</div>
                    <ul className="list-disc ml-5">
                      <li>Montage (lfm/Mindest): {EURO(geloCalc.positionen.montage)}</li>
                      <li>Anfahrt (km‑basiert): {EURO(geloCalc.positionen.anfahrt)}</li>
                    </ul>
                  </div>
                  <div className="bg-gray-50 rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between"><span>Zwischensumme (netto)</span><strong>{EURO(geloCalc.netto)}</strong></div>
                    {number(preisFaktorPct) !== 0 && (
                      <div className="flex items-center justify-between text-gray-700"><span>Preisfaktor ({number(preisFaktorPct)>0?"+":""}{number(preisFaktorPct)}%)</span><span>{EURO(geloCalc.netto*(number(preisFaktorPct)/100))}</span></div>
                    )}
                    <div className="flex items-center justify-between text-gray-600"><span>zzgl. MwSt. (19 %)</span><span>{EURO(geloCalc.netto*(1+number(preisFaktorPct)/100)*0.19)}</span></div>
                    <div className="flex items-center justify-between text-lg"><span>Gesamt (brutto)</span><strong>{EURO(geloCalc.netto*(1+number(preisFaktorPct)/100)*1.19)}</strong></div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* TREPPE */}
          <TabsContent value="treppe">
            <Card className="rounded-2xl shadow-sm">
              <CardContent className="p-4 md:p-6 space-y-6">
                <Section title="Geometrie & Optionen" hint="Stufenbasierte Kalkulation">
                  <div>
                    <Label>Stufen (Stk)</Label>
                    <Input type="number" min="1" step="1" value={t.stufen} onChange={(e) => setT({ ...t, stufen: e.target.value })} />
                  </div>
                  <div>
                    <Label>Stufenart</Label>
                    <Select value={t.stufenArt} onValueChange={(v) => setT({ ...t, stufenArt: v })}>
                      <SelectTrigger><SelectValue placeholder="Stufen" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="gitterrost">Gitterrost</SelectItem>
                        <SelectItem value="blechRiffel">Riffelblech</SelectItem>
                        <SelectItem value="holzBuche">Holz Buche</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center gap-2 mt-6">
                    <Checkbox id="lt" checked={t.laengentraeger} onCheckedChange={(c) => setT({ ...t, laengentraeger: Boolean(c) })} />
                    <Label htmlFor="lt">Längsträger (Aufpreis)</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox id="pd" checked={t.podest} onCheckedChange={(c) => setT({ ...t, podest: Boolean(c) })} />
                    <Label htmlFor="pd">Podest (Aufpreis)</Label>
                  </div>
                  <div>
                    <Label>Geländer (lfm, optional)</Label>
                    <Input type="number" min="0" step="0.5" value={t.gelaenderMeter} onChange={(e) => setT({ ...t, gelaenderMeter: e.target.value })} />
                  </div>
                </Section>

                <div className="border-t pt-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                  <div className="space-y-1">
                    <div className="font-semibold">Positionsübersicht</div>
                    <ul className="list-disc ml-5">
                      <li>Grundrahmen: {EURO(treppeCalc.positionen.grund)}</li>
                      <li>Stufen: {EURO(treppeCalc.positionen.stufenPreis)}</li>
                      {t.laengentraeger && <li>Längsträger: {EURO(treppeCalc.positionen.traeger)}</li>}
                      {t.podest && <li>Podest: {EURO(treppeCalc.positionen.podest)}</li>}
                      {number(t.gelaenderMeter) > 0 && <li>Treppengeländer: {EURO(treppeCalc.positionen.gelaender)}</li>}
                    </ul>
                  </div>
                  <div className="space-y-1">
                    <div className="font-semibold">Leistung vor Ort</div>
                    <ul className="list-disc ml-5">
                      <li>Montage: {EURO(treppeCalc.positionen.montage)}</li>
                      <li>Anfahrt (km‑basiert): {EURO(treppeCalc.positionen.anfahrt)}</li>
                    </ul>
                  </div>
                  <div className="bg-gray-50 rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between"><span>Zwischensumme (netto)</span><strong>{EURO(treppeCalc.netto)}</strong></div>
                    {number(preisFaktorPct) !== 0 && (
                      <div className="flex items-center justify-between text-gray-700"><span>Preisfaktor ({number(preisFaktorPct)>0?"+":""}{number(preisFaktorPct)}%)</span><span>{EURO(treppeCalc.netto*(number(preisFaktorPct)/100))}</span></div>
                    )}
                    <div className="flex items-center justify-between text-gray-600"><span>zzgl. MwSt. (19 %)</span><span>{EURO(treppeCalc.netto*(1+number(preisFaktorPct)/100)*0.19)}</span></div>
                    <div className="flex items-center justify-between text-lg"><span>Gesamt (brutto)</span><strong>{EURO(treppeCalc.netto*(1+number(preisFaktorPct)/100)*1.19)}</strong></div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* VORDACH */}
          <TabsContent value="vordach">
            <Card className="rounded-2xl shadow-sm">
              <CardContent className="p-4 md:p-6 space-y-6">
                <Section title="Abmessungen & Optionen" hint="m²‑basierte Kalkulation">
                  <div>
                    <Label>Breite (m)</Label>
                    <Input type="number" min="0.5" step="0.1" value={v.breite} onChange={(e) => setV({ ...v, breite: e.target.value })} />
                  </div>
                  <div>
                    <Label>Tiefe (m)</Label>
                    <Input type="number" min="0.5" step="0.1" value={v.tiefe} onChange={(e) => setV({ ...v, tiefe: e.target.value })} />
                  </div>
                  <div>
                    <Label>Konsolen (Stk)</Label>
                    <Input type="number" min="0" step="1" value={v.konsolen} onChange={(e) => setV({ ...v, konsolen: e.target.value })} />
                  </div>
                  <div className="flex items-center gap-2 mt-6">
                    <Checkbox id="ablauf" checked={v.ablauf} onCheckedChange={(c) => setV({ ...v, ablauf: Boolean(c) })} />
                    <Label htmlFor="ablauf">Ablauf/Rinne</Label>
                  </div>
                </Section>

                <div className="border-t pt-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                  <div className="space-y-1">
                    <div className="font-semibold">Positionsübersicht</div>
                    <ul className="list-disc ml-5">
                      <li>Tragwerk: {EURO(vordachCalc.positionen.tragwerk)}</li>
                      <li>Glas: {EURO(vordachCalc.positionen.glas)}</li>
                      <li>Konsolen: {EURO(vordachCalc.positionen.konsolen)}</li>
                      {v.ablauf && <li>Ablauf/Rinne: {EURO(vordachCalc.positionen.ablauf)}</li>}
                    </ul>
                  </div>
                  <div className="space-y-1">
                    <div className="font-semibold">Leistung vor Ort</div>
                    <ul className="list-disc ml-5">
                      <li>Montage: {EURO(vordachCalc.positionen.montage)}</li>
                      <li>Anfahrt (km‑basiert): {EURO(vordachCalc.positionen.anfahrt)}</li>
                    </ul>
                  </div>
                  <div className="bg-gray-50 rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between"><span>Zwischensumme (netto)</span><strong>{EURO(vordachCalc.netto)}</strong></div>
                    {number(preisFaktorPct) !== 0 && (
                      <div className="flex items-center justify-between text-gray-700"><span>Preisfaktor ({number(preisFaktorPct)>0?"+":""}{number(preisFaktorPct)}%)</span><span>{EURO(vordachCalc.netto*(number(preisFaktorPct)/100))}</span></div>
                    )}
                    <div className="flex items-center justify-between text-gray-600"><span>zzgl. MwSt. (19 %)</span><span>{EURO(vordachCalc.netto*(1+number(preisFaktorPct)/100)*0.19)}</span></div>
                    <div className="flex items-center justify-between text-lg"><span>Gesamt (brutto)</span><strong>{EURO(vordachCalc.netto*(1+number(preisFaktorPct)/100)*1.19)}</strong></div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* GLAS (Einzelplatten) */}
          <TabsContent value="glas">
            <Card className="rounded-2xl shadow-sm">
              <CardContent className="p-4 md:p-6 space-y-6">
                <Section title="Glaszuschnitt" hint="m²‑basierte Kalkulation">
                  <div>
                    <Label>Fläche (m²)</Label>
                    <Input type="number" min="0.1" step="0.1" value={gl.m2} onChange={(e) => setGl({ ...gl, m2: e.target.value })} />
                  </div>
                  <div>
                    <Label>Glas-Typ</Label>
                    <Select value={gl.typ} onValueChange={(v) => setGl({ ...gl, typ: v })}>
                      <SelectTrigger><SelectValue placeholder="Typ" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="vsg88">VSG 8.8</SelectItem>
                        <SelectItem value="esg12">ESG 12 mm</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Bohrungen (Stk)</Label>
                    <Input type="number" min="0" step="1" value={gl.bohrungen} onChange={(e) => setGl({ ...gl, bohrungen: e.target.value })} />
                  </div>
                  <div>
                    <Label>Kanten (lfm, poliert)</Label>
                    <Input type="number" min="0" step="0.1" value={gl.kantenMeter} onChange={(e) => setGl({ ...gl, kantenMeter: e.target.value })} />
                  </div>
                </Section>

                <div className="border-t pt-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                  <div className="space-y-1">
                    <div className="font-semibold">Positionsübersicht</div>
                    <ul className="list-disc ml-5">
                      <li>Glasgrundpreis: {EURO(glasCalc.positionen.grund)}</li>
                      <li>Bohrungen: {EURO(glasCalc.positionen.bohr)}</li>
                      <li>Kantenbearbeitung: {EURO(glasCalc.positionen.kante)}</li>
                    </ul>
                  </div>
                  <div className="space-y-1">
                    <div className="font-semibold">Leistung/Lieferung</div>
                    <ul className="list-disc ml-5">
                      <li>Anfahrt/Lieferpauschale (km‑basiert): {EURO(glasCalc.positionen.anfahrt)}</li>
                    </ul>
                  </div>
                  <div className="bg-gray-50 rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between"><span>Zwischensumme (netto)</span><strong>{EURO(glasCalc.netto)}</strong></div>
                    {number(preisFaktorPct) !== 0 && (
                      <div className="flex items-center justify-between text-gray-700"><span>Preisfaktor ({number(preisFaktorPct)>0?"+":""}{number(preisFaktorPct)}%)</span><span>{EURO(glasCalc.netto*(number(preisFaktorPct)/100))}</span></div>
                    )}
                    <div className="flex items-center justify-between text-gray-600"><span>zzgl. MwSt. (19 %)</span><span>{EURO(glasCalc.netto*(1+number(preisFaktorPct)/100)*0.19)}</span></div>
                    <div className="flex items-center justify-between text-lg"><span>Gesamt (brutto)</span><strong>{EURO(glasCalc.netto*(1+number(preisFaktorPct)/100)*1.19)}</strong></div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* KUNDENDATEN & ABSENDEN */}
        <Card className="rounded-2xl shadow-sm">
          <CardContent className="p-4 md:p-6 space-y-4">
            <h3 className="text-lg font-semibold">Kontaktdaten & Anfrage</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label>Name</Label>
                <Input value={kunde.name} onChange={(e) => setKunde({ ...kunde, name: e.target.value })} />
              </div>
              <div>
                <Label>E‑Mail</Label>
                <Input type="email" value={kunde.email} onChange={(e) => setKunde({ ...kunde, email: e.target.value })} />
              </div>
              <div>
                <Label>Telefon</Label>
                <Input value={kunde.telefon} onChange={(e) => setKunde({ ...kunde, telefon: e.target.value })} />
              </div>
              <div>
                <Label>Adresse (optional)</Label>
                <Input value={kunde.adresse} onChange={(e) => setKunde({ ...kunde, adresse: e.target.value })} />
              </div>
              <div>
                <Label>Entfernung (km) vom Standort</Label>
                <Input type="number" min="0" step="1" value={kunde.entfernungKm} onChange={(e) => setKunde({ ...kunde, entfernungKm: e.target.value })} />
              </div>
              <div>
                <Label>Wunschtermin Aufmaß</Label>
                <Input type="datetime-local" value={kunde.termin} onChange={(e)=>setKunde({ ...kunde, termin: e.target.value })} />
              </div>
              <div className="md:col-span-2">
                <Label>Bemerkung</Label>
                <Textarea rows={3} value={kunde.bemerkung} onChange={(e) => setKunde({ ...kunde, bemerkung: e.target.value })} />
              </div>
              <div className="flex items-start gap-2 md:col-span-2">
                <Checkbox id="ds" checked={kunde.datenschutz} onCheckedChange={(c) => setKunde({ ...kunde, datenschutz: Boolean(c) })} />
                <Label htmlFor="ds" className="text-sm leading-tight">Ich stimme zu, dass meine Angaben zur Kontaktaufnahme und für Rückfragen gespeichert werden. (DSGVO)</Label>
              </div>
            </div>
            <div className="flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
              <div className="text-sm text-gray-600">
                <div>Gesamtschätzung (netto, adj.): <strong>{EURO(summary.nettoAdj)}</strong> / Gesamt (brutto, adj.): <strong>{EURO(summary.bruttoAdj)}</strong></div>
                <div>Hinweis: Alle Angaben ohne Gewähr; endgültige Prüfung nach Aufmaß, Normen (z. B. DIN 18065) und Statik.</div>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={downloadJSON}>Konfiguration als JSON</Button>
                <Button variant="secondary" onClick={downloadPDF}>Angebot als PDF</Button>
                <Button disabled={!kunde.datenschutz} asChild>
                  <a href={sendMailLink()}>Anfrage per E‑Mail senden</a>
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ADMIN / DOKU */}
        <Card className="rounded-2xl shadow-sm">
          <CardContent className="p-4 md:p-6 space-y-3 text-sm text-gray-700">
            <div className="font-semibold">Admin‑Notizen (für Raphael)</div>
            <ul className="list-disc ml-5 space-y-1">
              <li>Alle Preise unter <code>PRICING_DEFAULTS</code> oben zentral anpassbar.</li>
              <li>Angebots‑E-Mail: <code>{"raphael@schlosserei-chromik.de"}</code> (in <code>KONTAKT_EMAIL</code>).</li>
              <li>Preisfaktor eignet sich für schnelle Rabatte/Teuerung (Materialindex, Projektgröße, Stammkunde etc.).</li>
              <li>Profilgrößen beeinflussen automatisch den lfm‑Basispreis (Profilfaktoren editierbar).</li>
              <li>RAL‑Sonderton löst Setup + lfm‑Zuschlag aus; Farbauswahl ist für die Doku im PDF/E‑Mail enthalten.</li>
              <li>Termin wird als ISO‑Zeitstempel übertragen und erscheint im PDF/E‑Mail.</li>
              <li>Optionales Backend: echte E‑Mail & PDF mit Logo als Bild, Kalender‑Slotbuchung, Leadspeicherung.</li>
            </ul>
          </CardContent>
        </Card>

        <footer className="text-xs text-gray-500 text-center pt-4 pb-8">
          © {new Date().getFullYear()} Schlosserei Chromik GbR · Richtpreise · Endgültige Angebote nur nach Vor‑Ort‑Aufmaß & Statikprüfung · Alle Angaben ohne Gewähr
        </footer>
      </div>
    </div>
  );
}
