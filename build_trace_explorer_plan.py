from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


OUTPUT = "/Users/raksh/Documents/New project/Trace_Explorer_10_Week_Project_Plan.docx"

BLACK = "000000"
NAVY = "203864"
PALE_BLUE = "EAF1F8"
PALE_GRAY = "F4F6F8"
MID_GRAY = "666666"
LIGHT_GRAY = "D9D9D9"
WHITE = "FFFFFF"


def set_cell_shading(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_borders(cell, color=LIGHT_GRAY, size="6"):
    tc_pr = cell._tc.get_or_add_tcPr()
    borders = tc_pr.first_child_found_in("w:tcBorders")
    if borders is None:
        borders = OxmlElement("w:tcBorders")
        tc_pr.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        element = borders.find(qn(f"w:{edge}"))
        if element is None:
            element = OxmlElement(f"w:{edge}")
            borders.append(element)
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), size)
        element.set(qn("w:color"), color)


def set_cell_margins(cell, top=110, start=120, bottom=110, end=120):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for name, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{name}"))
        if node is None:
            node = OxmlElement(f"w:{name}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_repeat_table_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)


def remove_paragraph_borders(paragraph_or_style):
    p_pr = paragraph_or_style._element.get_or_add_pPr()
    p_bdr = p_pr.find(qn("w:pBdr"))
    if p_bdr is not None:
        p_pr.remove(p_bdr)


def keep_with_next(paragraph):
    paragraph.paragraph_format.keep_with_next = True


def add_page_number(paragraph):
    run = paragraph.add_run()
    fld_char_begin = OxmlElement("w:fldChar")
    fld_char_begin.set(qn("w:fldCharType"), "begin")
    instr_text = OxmlElement("w:instrText")
    instr_text.set(qn("xml:space"), "preserve")
    instr_text.text = " PAGE "
    fld_char_end = OxmlElement("w:fldChar")
    fld_char_end.set(qn("w:fldCharType"), "end")
    run._r.append(fld_char_begin)
    run._r.append(instr_text)
    run._r.append(fld_char_end)


def style_run(run, size=None, bold=None, color=BLACK, italic=None):
    run.font.name = "Aptos"
    run._element.get_or_add_rPr().rFonts.set(qn("w:ascii"), "Aptos")
    run._element.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), "Aptos")
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic
    run.font.color.rgb = RGBColor.from_string(color)


def add_body(doc, text, *, bold_lead=None, space_after=7, keep=False):
    p = doc.add_paragraph()
    p.style = doc.styles["Body Text"]
    if bold_lead and text.startswith(bold_lead):
        lead = p.add_run(bold_lead)
        style_run(lead, bold=True)
        rest = p.add_run(text[len(bold_lead):])
        style_run(rest)
    else:
        run = p.add_run(text)
        style_run(run)
    p.paragraph_format.space_after = Pt(space_after)
    p.paragraph_format.line_spacing = 1.12
    p.paragraph_format.keep_together = True
    if keep:
        p.paragraph_format.keep_with_next = True
    return p


def add_bullets(doc, items):
    for item in items:
        p = doc.add_paragraph(style="List Bullet")
        p.paragraph_format.left_indent = Inches(0.28)
        p.paragraph_format.first_line_indent = Inches(-0.14)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.line_spacing = 1.08
        run = p.add_run(item)
        style_run(run)


def add_heading(doc, text, level=1):
    p = doc.add_paragraph(text, style=f"Heading {level}")
    keep_with_next(p)
    return p


def add_week(doc, number, dates, focus, work, useful, result):
    add_heading(doc, f"Week {number}  {dates}", level=2)
    p = doc.add_paragraph()
    p.style = doc.styles["Body Text"]
    focus_run = p.add_run(focus)
    style_run(focus_run, bold=True, color=NAVY)
    p.paragraph_format.space_after = Pt(5)
    p.paragraph_format.keep_with_next = True

    add_body(doc, work, space_after=5)
    add_body(doc, f"Why this is useful  {useful}", bold_lead="Why this is useful  ", space_after=5)
    add_body(doc, f"Expected result  {result}", bold_lead="Expected result  ", space_after=10)


doc = Document()
section = doc.sections[0]
section.page_width = Inches(8.5)
section.page_height = Inches(11)
section.top_margin = Inches(0.72)
section.bottom_margin = Inches(0.68)
section.left_margin = Inches(0.78)
section.right_margin = Inches(0.78)

styles = doc.styles
normal = styles["Normal"]
normal.font.name = "Aptos"
normal._element.rPr.rFonts.set(qn("w:ascii"), "Aptos")
normal._element.rPr.rFonts.set(qn("w:hAnsi"), "Aptos")
normal.font.size = Pt(10.8)
normal.font.color.rgb = RGBColor.from_string(BLACK)

body = styles["Body Text"]
body.font.name = "Aptos"
body._element.rPr.rFonts.set(qn("w:ascii"), "Aptos")
body._element.rPr.rFonts.set(qn("w:hAnsi"), "Aptos")
body.font.size = Pt(10.8)
body.font.color.rgb = RGBColor.from_string(BLACK)
body.paragraph_format.space_after = Pt(7)

title_style = styles["Title"]
title_style.font.name = "Aptos Display"
title_style._element.rPr.rFonts.set(qn("w:ascii"), "Aptos Display")
title_style._element.rPr.rFonts.set(qn("w:hAnsi"), "Aptos Display")
title_style.font.size = Pt(28)
title_style.font.bold = True
title_style.font.color.rgb = RGBColor.from_string(BLACK)
title_style.paragraph_format.space_after = Pt(10)

for style_name, size, before, after in (
    ("Heading 1", 17, 14, 7),
    ("Heading 2", 13, 11, 5),
):
    s = styles[style_name]
    s.font.name = "Aptos Display"
    s._element.rPr.rFonts.set(qn("w:ascii"), "Aptos Display")
    s._element.rPr.rFonts.set(qn("w:hAnsi"), "Aptos Display")
    s.font.size = Pt(size)
    s.font.bold = True
    s.font.color.rgb = RGBColor.from_string(BLACK)
    s.paragraph_format.space_before = Pt(before)
    s.paragraph_format.space_after = Pt(after)
    s.paragraph_format.keep_with_next = True

for list_style in ("List Bullet", "List Number"):
    styles[list_style].font.name = "Aptos"
    styles[list_style]._element.rPr.rFonts.set(qn("w:ascii"), "Aptos")
    styles[list_style]._element.rPr.rFonts.set(qn("w:hAnsi"), "Aptos")
    styles[list_style].font.size = Pt(10.8)
    styles[list_style].font.color.rgb = RGBColor.from_string(BLACK)

# Footer
footer = section.footer
footer_p = footer.paragraphs[0]
footer_p.text = ""
footer_p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
footer_p.paragraph_format.space_after = Pt(0)
add_page_number(footer_p)

# Cover and opening
title = doc.add_paragraph(style="Title")
title.add_run("Trace Explorer Ten Week Project Plan")
remove_paragraph_borders(title_style)
remove_paragraph_borders(title)

subtitle = doc.add_paragraph()
subtitle.alignment = WD_ALIGN_PARAGRAPH.LEFT
subtitle.paragraph_format.space_after = Pt(14)
run = subtitle.add_run("Agentic AI Project 1   October to December 2026")
style_run(run, size=13, color=NAVY, bold=True)

meta = doc.add_paragraph()
meta.paragraph_format.space_after = Pt(18)
run = meta.add_run("Planned completion 15 December 2026")
style_run(run, size=10, color=MID_GRAY)

add_heading(doc, "Purpose of this plan", 1)
add_body(
    doc,
    "This plan describes how we will improve Trace Explorer during a ten week college project. "
    "The work will stay small enough to finish by 15 December while still producing a useful research prototype. "
    "Our main goal is to help a user understand why an AI agent failed, compare that failure with a successful run, "
    "and see a reasonable correction.",
)

add_heading(doc, "Current project", 1)
add_body(
    doc,
    "Trace Explorer is the execution monitoring part of the larger Mission Control project. It currently reads completed "
    "agent traces and presents them through a dashboard. A user can inspect each step, review tool use and errors, group "
    "similar failures, compare runs, and study overall patterns across many executions.",
)
add_body(
    doc,
    "The current system is useful for showing what happened. The next version will focus on explaining why a failure happened "
    "and what change could have prevented it.",
)

add_heading(doc, "Data and project scale", 1)
add_body(
    doc,
    "We do not currently have access to IBM production data. We will therefore build a controlled test set from the OpenClaw "
    "traces already used in the project. We will create realistic successful and failed examples and record the known cause of "
    "each failure. This is appropriate for a college research prototype because it lets us test the method against answers we "
    "already know. We will clearly describe the data as controlled and synthetic rather than IBM production data.",
)

add_heading(doc, "Proposed design", 1)
add_body(doc, "The improved system will follow a simple five step flow:")
add_bullets(
    doc,
    [
        "Collect a set of successful and failed agent executions.",
        "Identify the original cause of each failure and the later steps it affected.",
        "Compare a failed execution with a similar successful execution.",
        "Explain the important difference and suggest a possible correction.",
        "Evaluate whether this helps people understand failures faster and more accurately.",
    ],
)

doc.add_page_break()

add_heading(doc, "Core work for the ten weeks", 1)
add_body(
    doc,
    "The core scope has four parts. These are the features we should finish before starting optional work.",
)

core_table = doc.add_table(rows=1, cols=2)
core_table.alignment = WD_TABLE_ALIGNMENT.CENTER
core_table.autofit = False
core_table.columns[0].width = Inches(2.0)
core_table.columns[1].width = Inches(4.8)
headers = ["Area", "What we will deliver"]
for i, text in enumerate(headers):
    cell = core_table.rows[0].cells[i]
    cell.width = core_table.columns[i].width
    set_cell_shading(cell, NAVY)
    set_cell_borders(cell)
    set_cell_margins(cell)
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
    p = cell.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    r = p.add_run(text)
    style_run(r, size=10, bold=True, color=WHITE)
set_repeat_table_header(core_table.rows[0])

core_rows = [
    ("Controlled test data", "A clear set of realistic successful and failed traces with a known cause and expected correction."),
    ("Failure explanation", "A view that separates the original cause, the first visible error, later effects, and final result."),
    ("Run comparison", "A comparison that shows where a failed run first became meaningfully different from a similar successful run."),
    ("Evaluation", "A small study that measures whether the improved system helps users diagnose failures better than ordinary logs."),
]
for idx, (area, delivery) in enumerate(core_rows):
    row = core_table.add_row()
    for i, text in enumerate((area, delivery)):
        cell = row.cells[i]
        cell.width = core_table.columns[i].width
        set_cell_shading(cell, PALE_BLUE if idx % 2 == 0 else WHITE)
        set_cell_borders(cell)
        set_cell_margins(cell)
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        p = cell.paragraphs[0]
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(text)
        style_run(r, size=9.7, bold=(i == 0))

add_heading(doc, "Schedule at a glance", 1)
summary = doc.add_table(rows=1, cols=3)
summary.alignment = WD_TABLE_ALIGNMENT.CENTER
summary.autofit = False
widths = [Inches(0.8), Inches(1.55), Inches(4.45)]
for i, text in enumerate(("Week", "Dates", "Main focus")):
    cell = summary.rows[0].cells[i]
    cell.width = widths[i]
    set_cell_shading(cell, NAVY)
    set_cell_borders(cell)
    set_cell_margins(cell, 95, 100, 95, 100)
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
    p = cell.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER if i < 2 else WD_ALIGN_PARAGRAPH.LEFT
    r = p.add_run(text)
    style_run(r, size=9.5, bold=True, color=WHITE)
set_repeat_table_header(summary.rows[0])

schedule = [
    ("1", "Oct 1 to 7", "Confirm the scope and define the failure examples"),
    ("2", "Oct 8 to 14", "Create and check the controlled test data"),
    ("3", "Oct 15 to 21", "Build the failure cause and propagation analysis"),
    ("4", "Oct 22 to 28", "Add the failure explanation view"),
    ("5", "Oct 29 to Nov 4", "Match failed runs with similar successful runs"),
    ("6", "Nov 5 to 11", "Build the improved comparison view"),
    ("7", "Nov 12 to 18", "Add correction suggestions and a corrected example"),
    ("8", "Nov 19 to 25", "Prepare the evaluation"),
    ("9", "Nov 26 to Dec 2", "Run the evaluation and review the results"),
    ("10", "Dec 3 to 9", "Complete the application, report, and demonstration"),
]
for idx, values in enumerate(schedule):
    row = summary.add_row()
    for i, text in enumerate(values):
        cell = row.cells[i]
        cell.width = widths[i]
        set_cell_shading(cell, PALE_GRAY if idx % 2 else WHITE)
        set_cell_borders(cell)
        set_cell_margins(cell, 80, 100, 80, 100)
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER if i < 2 else WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(text)
        style_run(r, size=9.2, bold=(i == 0))

doc.add_page_break()

add_heading(doc, "Detailed weekly plan", 1)
add_week(
    doc, 1, "October 1 to 7", "Agree on the final scope",
    "We will decide exactly what the final demonstration should show. We will select a small set of failure types, such as a failed tool, a repeated action, a missing verification step, or an agent stopping too early. For each type, we will define the cause, the visible error, and the expected correction.",
    "A fixed scope will keep the project realistic and prevent us from adding unrelated features during the semester.",
    "A short project specification and a final list of failure scenarios.",
)
add_week(
    doc, 2, "October 8 to 14", "Create the controlled test data",
    "We will use the existing OpenClaw traces as a starting point and create realistic successful and failed versions. Each failed run will include a known cause and a matching successful example. We will also record whether a trace is original, modified, or fully synthetic.",
    "Known answers will let us check whether Trace Explorer identifies the correct problem instead of only producing a plausible explanation.",
    "A reviewed dataset that can support development, demonstration, and evaluation.",
)

add_week(
    doc, 3, "October 15 to 21", "Build the failure cause analysis",
    "We will connect the important steps in each run and distinguish the original cause from later symptoms. The system will record the first visible error, the steps affected afterward, and the final outcome.",
    "Users often see the final error but cannot tell what started the problem. This feature will provide a clearer explanation.",
    "A working analysis that produces a simple failure chain for each controlled case.",
)
add_week(
    doc, 4, "October 22 to 28", "Show how the failure developed",
    "We will add a clear view to the existing interface. It will highlight the original cause, the first visible error, the affected later steps, and the final result. The explanation will use plain language and link back to the relevant trace steps.",
    "A visual explanation will reduce the need to read a long event log and manually reconstruct the failure.",
    "The first complete demonstration of a failure from its cause to its final effect.",
)

doc.add_page_break()

add_week(
    doc, 5, "October 29 to November 4", "Find a useful successful comparison",
    "When a run fails, the system will select a similar successful run. It will consider the task, the tools used, the general sequence of steps, and other available details. The selected run will act as a practical reference rather than a perfect match.",
    "A successful example makes it easier to see what the failed agent could have done differently.",
    "Automatic matching between failed runs and suitable successful examples.",
)
add_week(
    doc, 6, "November 5 to 11", "Explain where the two runs became different",
    "We will improve the comparison screen so that it shows the last similar point, the first important difference, and any missing or incorrect step. A short summary will explain the difference in normal language.",
    "The user should be able to understand the comparison without studying every event in both runs.",
    "A comparison view that explains why one run failed while the other succeeded.",
)

add_week(
    doc, 7, "November 12 to 18", "Suggest a possible correction",
    "The system will give a simple recommendation based on the failure type. It may suggest retrying a failed tool, adding a verification step, collecting more information, changing strategy, or asking for human help. We will also prepare a controlled corrected version of one or more failed runs.",
    "A diagnosis becomes more useful when it leads to a clear action that can be discussed or tested.",
    "A recommendation panel and a before and after example showing the original and corrected execution.",
)

add_week(
    doc, 8, "November 19 to 25", "Prepare the project evaluation",
    "We will create a small set of debugging tasks for users. One condition will use ordinary execution logs, and the other will use Trace Explorer. We will prepare questions, scoring rules, consent language if required, and a short usability survey.",
    "The evaluation will show whether the project improves diagnosis rather than only adding a more attractive interface.",
    "A complete evaluation package tested in a small pilot.",
)

doc.add_page_break()

add_week(
    doc, 9, "November 26 to December 2", "Run the evaluation and study the results",
    "We will conduct the study with a small group of participants. We will measure how long they take, whether they find the correct cause, whether they choose a suitable correction, and how confident they feel. We will also record usability feedback.",
    "These results will provide evidence about the value and limits of the improved system.",
    "A cleaned result set, basic analysis, and a list of final improvements.",
)
add_week(
    doc, 10, "December 3 to 9", "Complete the final project",
    "We will fix important problems found during the evaluation, prepare the final demonstration, update the project documentation, and write the final results and limitations. We will also prepare figures and presentation material for the professor and IBM collaborators.",
    "A stable final version and a clear explanation of what the project achieved are more valuable than unfinished extra features.",
    "A complete application, final report, evaluation summary, and rehearsed demonstration.",
)

add_heading(doc, "Final buffer  December 10 to 15", 2)
add_body(
    doc,
    "These days will be reserved for unexpected bugs, final document edits, demonstration practice, and submission preparation. "
    "New core features should not be started during this period.",
)

add_heading(doc, "Why this work is useful", 1)
add_bullets(
    doc,
    [
        "It explains the cause of a failure instead of only showing the final error.",
        "It gives the user a successful example for comparison.",
        "It connects the diagnosis to a practical correction.",
        "It creates a repeatable way to study agent failures with controlled data.",
        "It provides evidence about whether the interface actually helps users.",
    ],
)

doc.add_page_break()

add_heading(doc, "Optional work if time permits", 1)
add_body(
    doc,
    "Optional work will begin only after the core features and evaluation are stable. The options are listed in priority order.",
)

optional = [
    ("Recorded live playback", "Play an existing trace one event at a time so the dashboard appears to monitor an active run."),
    ("Early warnings", "Show simple warnings when the agent repeats an action, receives several tool errors, or appears to stop making progress."),
    ("Pause and retry demonstration", "Allow the user to pause the recorded playback and choose a prepared retry or correction."),
    ("Additional scenarios", "Add more failure types or traces from another public agent framework if suitable data is available."),
]
for title_text, body_text in optional:
    p = doc.add_paragraph()
    p.style = doc.styles["Body Text"]
    p.paragraph_format.space_after = Pt(7)
    r = p.add_run(f"{title_text}  ")
    style_run(r, bold=True, color=NAVY)
    r = p.add_run(body_text)
    style_run(r)

add_heading(doc, "Work outside this project", 1)
add_body(
    doc,
    "The ten week plan does not include connection to IBM production systems, support for every agent framework, enterprise security, "
    "or full control of live agents. These are reasonable future directions, but they require data access, infrastructure, and testing "
    "beyond the current semester.",
)

add_heading(doc, "Expected final result", 1)
add_body(
    doc,
    "By 15 December, we expect to have a working research prototype that can take a controlled failed execution, identify its known "
    "cause, show how the problem affected later steps, compare it with a similar successful execution, and recommend a possible "
    "correction. The evaluation will show whether this approach helps users diagnose failures more quickly or accurately than normal logs.",
)

add_heading(doc, "Project summary", 1)
add_body(
    doc,
    "The project will move Trace Explorer from basic execution viewing toward guided failure analysis. The scope is intentionally limited "
    "to a college research prototype. Controlled OpenClaw based data will allow us to build and test the main ideas without making claims "
    "about IBM production systems. The four priorities are reliable test data, clear failure explanations, useful run comparisons, and a "
    "small human evaluation. Optional live playback will be added only if the main work is complete.",
)

doc.core_properties.title = "Trace Explorer Ten Week Project Plan"
doc.core_properties.subject = "Agentic AI Project 1 plan for October to December 2026"
doc.core_properties.author = "Project Team"
doc.core_properties.keywords = "Trace Explorer, Agentic AI, Mission Control, project plan"

doc.save(OUTPUT)
print(OUTPUT)
