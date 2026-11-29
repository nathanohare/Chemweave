// The British spellings the UI text lint (scripts/lint-ui-text.mjs) refuses, in a file of its own with
// no imports so the app can use the same list: Developer ▸ Style Check finds them in the window as it
// is (src/ui/style-check.ts). No lookbehind here: the app runs on Safari 15.4 (docs/developers.md).

/**
 * British spellings (UI rule 2, S29). Whole words only, so "colors" passes and a proper name can
 * still be written in KNOWN_UI_TEXT. Chemistry names IUPAC spells the British way (aluminium,
 * caesium) are not listed.
 */
export const BRITISH = [
  /\b(colour|behaviour|favour|favourite|flavour|honour|labour|neighbour|harbour|armour|humour|rumour)(s|ed|ing|ite|ites|ful|less)?\b/i,
  /\b(centre|centred|centres|centring|metre|metres|litre|litres|millilitre|millilitres|fibre|fibres|theatre)\b/i,
  /\b(grey|greys|greyed|greyish|greyscale|greyscales)\b/i,
  /\b(organis|italicis|realis|recognis|normalis|optimis|customis|minimis|maximis|initialis|visualis|summaris|prioritis|categoris|standardis|synchronis|authoris|finalis|serialis|capitalis|emphasis|memoris|characteris|utilis|apologis|criticis|specialis|localis|personalis|randomis|parametris|symbolis|digitis|stabilis|neutralis|crystallis|polymeris|ionis|isomeris|racemis|epimeris|aromatis)(e|ed|es|ing|ation|ations|er|ers)\b/i,
  /\b(analys|catalys|hydrolys|paralys|dialys|electrolys|photolys|pyrolys)(e|ed|es|ing)\b/i,
  /\bsulph(ur|urs|ate|ates|ide|ides|ite|ites|onyl|onate|onates|oxide|oxides|one|ones|onic|uric|urous|onamide|onamides)\b/i,
  /\b(judgement|judgements|whilst|amongst|towards)\b/i,
  /\b(catalogue|catalogues|dialogue|dialogues|programme|programmes|artefact|artefacts|licence|licences|cheque|cheques)\b/i,
  /\b(labelled|labelling|modelled|modelling|travelled|travelling|cancelled|cancelling|levelled|levelling|signalled|signalling|totalled|totalling)\b/i,
  /\b(anticlockwise)\b/i,
];
