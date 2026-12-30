/* The reusable prompt for turning a new photo into a map file. */
const MAP_PROMPT = `I'm an A level student. Turn the attached photo of my handwritten mind map into a map file for my website. Do it in two steps.

STEP 1: LIST, THEN STOP
List every box (number, exact words, pen colour, highlighted or underlined words) and every arrow (from > to, plus any words on it), including links between branches. Ask me about anything you can't read; never guess. List separately any spelling fixes and anything that looks factually wrong. Wait for me to confirm.

STEP 2: MAP FILE
After I confirm, reply with one JSON file (a downloadable .json file if you can, otherwise one code block) and nothing else.

RULES
- Keep my wording, order and structure. Fix only spelling and grammar. Never change facts without asking me.
- Copy every arrow exactly: same start, end and direction. Don't remove any, and tell me about any you add.
- AO2: "ao":"for" with "colour":"green" for strengths; "ao":"against" with "colour":"pink" for weaknesses. For AO1 use "ao":"ao1" and the pen colour I used.
- Extra detail on MY OWN point goes in that box's "detail" with "detailSource".
- A DIFFERENT scholar goes in a new box with "added":true and a "source". Join it with one arrow from the point it answers.
- I'm aiming for an A/A*. Additions should mostly help evaluation (AO2): a strong criticism, or a reply to one.
- I find quotes hard to remember. Write additions in plain words and prefer a scholar's own analogy or example. Quote only a few key words, if any. Keep the quotes I wrote myself.
- Only add something if you have opened and checked a real source: author, title, and page or link. Never invent a source or quote. If you can't check it, leave it out.

FORMAT
{
 "format": "mindmap", "version": 1,
 "title": "", "subject": "Religious Studies (OCR H573)", "section": "", "topic": "",
 "boxes": [
  {"id":"b1", "text":"", "x":0, "y":0, "w":200, "colour":"black", "ao":"ao1", "shape":"text",
   "detail":"", "detailSource":"", "added":false, "source":""}
 ],
 "arrows": [
  {"id":"a1", "from":"b1", "to":"b2", "label":"", "direction":"forward", "colour":"black"}
 ],
 "report": ["one line for each addition with its source, each correction, and each thing that may be wrong"]
}
- x and y: the CENTRE of the box on my page, treating the page as about 1900 wide (left 0, top 0). w: the box's width on the same scale.
- text: **double stars** round highlighted words, __double underscores__ round underlined words, \\n for a new line.
- colour: black, teal, green, pink, blue, purple, red or orange. Give the title box my highlighter colour: every highlight on the map then matches it.
- ao: ao1, for, against or none (use none for the main title).
- shape: title (main title only), text, outline (I drew a box round it) or triangle (exactly 3 lines: top, bottom left, bottom right).
- direction: forward, back, both or none (a line with no arrowhead).
- section: Philosophy of Religion, Religion and Ethics, or Developments in Religious Thought (Christianity).
- Every id must be different, and every arrow must use ids that exist.`;
if (typeof module !== 'undefined') module.exports = MAP_PROMPT;
