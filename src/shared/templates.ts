// Ready-made plans use ordinary steps. Every step and dependency can be edited before approval.
import { wantsChecker } from './plan.ts';
import type { Limit, ReviewLevel, Section, StepSettings } from './types.ts';

/** "files" expands to the initial attachments. "unlessFiles" asks for an input only when there are none. */
export type TemplateStep = {
  id: string; name: string; format: StepSettings['format']; goal: string; opens: string[];
  checks?: string[]; skill?: string; auto?: boolean; lock?: boolean; minutes?: number;
  /** What stands in the box already. {mac} is this computer. */
  starts?: string; limit?: Limit; unlessFiles?: true; page?: Section[];
};
export type Template = { id: string; name: string; prompt: string; says: string; /** Said if you added no files. */ lacks?: string; steps: TemplateStep[] };

const WRITING = 'artlands-human-writing';
const FIGURES = 'chenliu-1996-scientific-figure-making';
/** The part in which a step names rule documents that it was not given. The page offers to add them. */
export const MISSING = 'Missing documents';
/** What only the applicant knows, asked before anything is written. */
const TEAM = `Fill in what you know. What you leave as it is stays open, and nobody will guess it:
- Principal investigator, other key people and their roles: not decided yet
- Who will use the results, and which of them have already agreed: not decided yet
- Total to request, and how long the project lasts: not decided yet
- Salary, fringe and indirect cost rates, or who can give them: not decided yet
- Equipment or services already chosen, with prices or quotes: not decided yet
- Commitments that exist already, such as space, staff time or letters from partners: not decided yet`;
const part = (title: string, show: Section['show'], what: string, beside = false): Section => ({ title, show, what, beside });

const paper: Template = {
  id: 'paper', name: 'Research Paper',
  prompt: 'What is your research question? Describe your data or simulation, available hardware and target venue.',
  says: 'Choose a study, approve the method and code, then turn the results into a reviewed paper, a reproduction guide, a response to reviewers and slides.',
  lacks: 'You have added no data. If the study needs some, open Research plan and add the file there.',
  steps: [
    {
      id: 'hardware', name: 'Hardware', format: 'you', opens: [],
      goal: 'Where can the study run? Save the suggested Mac settings or describe the other computer, available memory, accelerators, access method and time limit. Include any restrictions on where data may be processed.',
      starts: 'The experiment runs on this Mac: {mac}. There is no other hardware for it.',
    },
    {
      id: 'sources', name: 'Literature', format: 'src', opens: ['question'],
      goal: 'Find the closest primary studies, a recent synthesis where available, the methods they rely on and credible contrary findings. Search alternative terms for the question. Favor direct evidence and original sources over citation counts.',
      checks: ['Each source bears on the question, method or comparison', 'The selection represents conflicting evidence where available'],
    },
    {
      id: 'background', name: 'Background', format: 'md', opens: ['question', 'sources'], skill: WRITING,
      goal: 'Compare the approved sources by population, design, measures, findings and limitations. Explain which differences could account for disagreement. Cite each claim by source key and distinguish abstracts from full texts. End with the closest prior result and a specific unanswered question. Limit novelty claims to the sources examined.',
      checks: ['The comparison accounts for conflicting findings', 'The proposed contribution follows from a documented gap'],
    },
    {
      id: 'ideas', name: 'Brainstorm', format: 'ideas', opens: ['question', 'hardware', 'sources', 'background', 'files'],
      goal: 'Propose distinct ways to resolve the gap, including a simple baseline or replication where useful. For each, identify the comparison, observable outcome, data required, main threat to validity and cost on the available hardware. Distinguish studies possible now from those that need new data. Use simulation only when it addresses the question.',
    },
    {
      id: 'plan', name: 'Research plan', format: 'md', opens: ['question', 'hardware', 'background', 'ideas', 'files'], lock: true,
      goal: 'Specify the chosen study before examining outcomes. Use a short headed section for each item below. Respect data permissions and the stated hardware. Prefer a local run within ten minutes using numpy, pandas, scipy, statsmodels or matplotlib, offline without a GPU. For other hardware give the requirements and identify unconfirmed resources.',
      page: [
        part('Question', 'text', 'Population, comparison, hypothesis and what result would count against it.'),
        part('Data', 'text', 'Identify real files, provenance, units, inclusion rules and missing values. Name any missing input. For a planned simulation specify the generator, assumptions and seed.'),
        part('Method', 'list', 'Ordered operations, baseline, controls, splits if applicable, and safeguards against bias or leakage. Give enough detail to implement each operation.'),
        part('Main measure', 'text', 'Define one primary measure, its units, denominator, direction and how to quantify uncertainty where justified.', true),
        part('Robustness', 'list', 'Specify a sensitivity check or negative control and how to interpret a disagreement. Separate exploratory analyses.'),
        part('Resources', 'text', 'Execution environment, estimated runtime and what the program should check before it starts.', true),
        part('Limits', 'list', 'What the study cannot establish, including plausible alternative explanations and any access or approval still required.', true),
      ],
      checks: ['The design implements the chosen idea with a falsifiable comparison', 'One primary measure and its interpretation are fixed in advance', 'Data provenance, uncertainty and feasibility are explicit'],
    },
    {
      id: 'code', name: 'Code', format: 'code', opens: ['hardware', 'plan', 'files'], skill: FIGURES,
      goal: 'Implement the approved plan in reproducible stages. Validate required files, columns, units and exclusions. Stop with a specific message on missing or invalid inputs. Generate synthetic observations only for an explicitly planned simulation. Fix random seeds, report sample counts, the primary estimate and planned checks, and draw a labeled figure showing the comparison and uncertainty where available.',
      checks: ['The program implements the locked plan including its baseline and robustness check', 'Missing inputs cannot silently become simulated data', 'Reported values and figure labels identify the groups, units and data source'],
    },
    {
      id: 'run', name: 'Experiment', format: 'run', opens: ['plan', 'code', 'files'],
      goal: 'Run the approved program. Report the data source, sample flow, primary estimate, uncertainty, comparison, figure and sensitivity results it actually produced. Mark any omitted analysis, warning or discrepancy and explain its effect on interpretation.',
      checks: ['The report distinguishes observed and simulated results', 'Departures from the plan and missing outputs are explicit'],
    },
    {
      id: 'results', name: 'Results', format: 'md', opens: ['question', 'plan', 'run'], skill: WRITING,
      goal: 'Answer the question in plain language. Start with the primary comparison, magnitude, units and uncertainty. Explain the figure, robustness checks, null or contradictory findings, departures from the plan and competing explanations. Separate planned findings from exploration. State which claims the design rules out.',
      checks: ['Every quantitative finding can be located in the run', 'The interpretation respects uncertainty and the study design'],
    },
    {
      id: 'reproduce', name: 'Reproduction guide', format: 'md', opens: ['hardware', 'plan', 'code', 'run', 'results'],
      goal: 'Write a practical guide for an independent reader using the approved program. Describe the actual run and mark unknown details. Avoid private paths, credentials and raw records. Do not claim a separate replication.',
      page: [
        part('Inputs and environment', 'table', 'Item, required version or schema, provenance and access conditions. Include software and hardware.'),
        part('How to repeat the run', 'list', 'Preparation, settings, seeds and ordered execution steps for the approved environment.'),
        part('Expected outputs', 'table', 'Map each principal finding and figure to the program output and a way to check it.'),
        part('Known gaps', 'list', 'Missing versions, restricted materials, deviations and sources of variation.', true),
      ],
      checks: ['Instructions match the approved code and data access restrictions', 'Each principal finding maps to an output'],
    },
    {
      id: 'next', name: 'Next move', format: 'pick', opens: ['question', 'plan', 'results', 'reproduce'],
      goal: 'Compare writing up the present study, extending the same analysis and revising the design. For each explain what it would establish, the strongest objection, the extra work and which steps would need to be reopened or repeated. Keep negative findings visible.',
      checks: ['Each option addresses a specific result or limitation'],
    },
    {
      id: 'paper', name: 'Paper', format: 'tex', opens: ['question', 'sources', 'background', 'plan', 'run', 'results', 'reproduce', 'next'], skill: WRITING,
      goal: 'Draft a complete manuscript for the requested venue and audience. Include an informative title, abstract, contribution, related work, reproducible methods, results with labeled figures or tables, discussion, limitations, conclusion and references. State data and code availability only as documented. Follow the chosen next move. Identify pending analyses as future work until new results are approved.',
      checks: ['The abstract and conclusion agree with the primary analysis', 'Citations support the claims they accompany', 'Figures, uncertainty, deviations and limitations are explained'],
    },
    {
      id: 'review', name: 'Paper review', format: 'review', opens: ['question', 'sources', 'plan', 'run', 'results', 'reproduce', 'paper'],
      goal: 'Review as a skeptical subject specialist. Compare novelty with the closest cited work, methods with the approved plan, and the abstract, tables, figures and conclusions with the outputs. Assess bias, uncertainty, reproducibility and venue fit. For each major concern identify the passage, evidence, consequence and smallest adequate fix. Distinguish editorial changes from work needing new data.',
    },
    {
      id: 'final', name: 'Final paper', format: 'tex', opens: ['question', 'sources', 'background', 'plan', 'run', 'results', 'reproduce', 'next', 'paper', 'review'], skill: WRITING,
      goal: 'Revise the complete manuscript against the independent reviews. Resolve conflicting suggestions using the approved evidence. Narrow unsupported claims and disclose unresolved limitations. Check the abstract against the final results, all cross-references, units, captions, citations, availability statements and supplied venue rules. Keep reviewer correspondence separate.',
      checks: ['Every mandatory concern is corrected or reflected in the stated limits', 'The paper reports only completed analyses', 'The final text, figures and references agree'],
    },
    {
      id: 'response', name: 'Reviewer response', format: 'md', opens: ['question', 'paper', 'review', 'final', 'reproduce'],
      goal: 'Compare the original and revised manuscripts. Prepare a point-by-point reply and a separate author checklist. Report only changes visible in the revision. Never assert submission, author consent or approval without evidence.',
      page: [
        part('Response to reviewers', 'table', 'Reviewer, concern, response, exact revised section and remaining issue. Explain any disagreement.'),
        part('Before submission', 'list', 'Check venue limits, anonymization, citations, figures and reproducibility materials. Flag missing author, disclosure, ethics or availability statements where applicable.'),
        part('Open decisions', 'list', 'Which concerns require the author, another run or a narrower claim? Say explicitly if none remain.', true),
      ],
      checks: ['Every required fix has a traceable disposition', 'Unresolved concerns are visible to the authors'],
    },
    {
      id: 'slides', name: 'Slides', format: 'deck', opens: ['question', 'run', 'final', 'response'],
      goal: 'Prepare a ten-minute research talk of about eight slides. Lead with the question and contribution, illustrate the comparison and method, show the principal figure with readable labels, then explain uncertainty, limitations and the next decision. Cite the paper and use outstanding reviewer concerns to prepare a closing discussion question.',
      checks: ['Each slide makes one point', 'Every finding agrees with the final paper and run'],
    },
  ],
};

const grant: Template = {
  id: 'grant', name: 'Grant Proposal',
  prompt: 'What will the project achieve, for whom and how? Include your team, timeline and funding request.',
  says: 'Attach the funding call. Choose a direction, plan the work and budget, then prepare a panel-reviewed proposal, a one-page summary and a submission checklist.',
  steps: [
    {
      id: 'call', name: 'Funding call', format: 'you', opens: [], unlessFiles: true,
      goal: 'Attach the current funding call or paste its full text, including amendments, review criteria and budget rules. Include the funder, opportunity number and deadline if known.',
    },
    {
      id: 'team', name: 'Team and budget', format: 'you', opens: [],
      goal: 'Who does the work, for whom, and with how much money? These facts decide what can be proposed, and only you have them. A rough answer is enough.',
      starts: TEAM,
    },
    {
      id: 'requirements', name: 'Requirements', format: 'md', opens: ['question', 'call', 'files'],
      goal: 'Identify the governing call and amendments among the files. Separate official rules from applicant preferences. Cite the page or section for each rule and retain exact limits, units and dates. If the call is missing or incomplete, identify what must be supplied before eligibility or compliance can be assessed.',
      page: [
        part('Eligibility and fit', 'text', 'Funder, opportunity, scope, exclusions and applicant eligibility. Give a supported recommendation to proceed, clarify or decline.'),
        part('Required materials', 'table', 'Each mandatory or optional item, source location, content, format, length and exclusions from the limit. Include attachments and portal fields.'),
        part('Funding rules', 'list', 'Award range, duration, allowable costs, matching funds, indirect cost rules and exceptions.'),
        part('Review criteria', 'table', 'Criterion, weight if stated and evidence reviewers expect.'),
        part('Deadlines', 'timeline', 'Letters of intent, internal dates if supplied, submission route, deadline and time zone.', true),
        part(MISSING, 'list', 'Every guide, form or amendment that the call says applies and that is not among the files, one in each line: its name, what it governs, and its web address exactly as the call gives it. Write none if there is none.', true),
        part('Open questions', 'list', 'Missing instructions, conflicts, disqualifiers and who can clarify each issue.', true),
      ],
      checks: ['Rules are traceable to the supplied call or marked unknown', 'Eligibility, deadlines, limits, costs and scoring are covered'],
    },
    {
      id: 'direction', name: 'Direction', format: 'ideas', opens: ['question', 'team', 'requirements', 'files'],
      goal: 'Propose distinct directions for this funding call. Vary the central aim, approach or intended beneficiaries. For each direction, explain the aim and audience, evidence of need, potential impact, fit with the published review criteria, resource trade-offs and strongest likely reviewer objection. If fit is weak or eligibility uncertain, say what to clarify before proceeding and when to defer.',
      checks: ['Each option states its fit and risks', 'No option assumes an unconfirmed commitment'],
    },
    {
      id: 'outline', name: 'Outline', format: 'md', opens: ['question', 'team', 'requirements', 'direction', 'files'],
      goal: 'Turn the chosen direction into a proposal outline in the order required by the call. Open with the unmet need, the central idea and why this team could deliver it. Give each specific aim a measurable outcome. Map sections to evaluation criteria, evidence, owner and length. Reconcile section allocations with each cap, separating attachments. List applicant decisions and any missing commitments.',
      checks: ['The aims follow the selected direction', 'Every required section and criterion has a place', 'Length allocations fit the stated limits'],
    },
    {
      id: 'evidence', name: 'Evidence of need', format: 'src', opens: ['question', 'outline', 'files'],
      goal: 'Find public evidence for the scale of the problem, gaps in existing approaches and feasibility of the proposed work. Prioritize original statistics, relevant populations, rigorous evaluations and competing explanations. Use public topic terms only. Keep confidential project details out of searches.',
      checks: ['Evidence addresses the proposed aims and target population', 'Each source has a clear use in the proposal'],
    },
    {
      id: 'work', name: 'Work plan', format: 'md', opens: ['question', 'team', 'requirements', 'outline', 'evidence', 'files'],
      goal: 'Design a feasible delivery plan within the funding period. Use the approved evidence to compare alternatives and identify assumptions to test before committing resources. Use roles when names are unknown. Distinguish proposed responsibilities from confirmed commitments. For an instrument or other system choose one concrete design: name each main part with its type, its capacity and a target value that can be tested, and say what a quote or a trial still has to confirm. Make the plan concrete enough to cost and evaluate.',
      page: [
        part('Specific aims', 'cards', 'For each aim specify the problem, approach, dependencies, deliverable and completion test.'),
        part('Milestones', 'timeline', 'Sequence activities, decision points and deliverables by project period. Show which tasks can overlap.'),
        part('Team and resources', 'table', 'Role, effort, capability, facilities or partner contribution, supporting file and confirmation status.'),
        part('Risks and alternatives', 'table', 'Risk, warning sign, mitigation, alternative and responsible role.'),
        part('Approvals and stewardship', 'list', 'Applicable permissions, accessibility, ethics, data protection and sharing responsibilities. Mark outstanding actions.', true),
      ],
      checks: ['Every aim has an owner, milestone and completion test', 'Activities fit the award period', 'Unconfirmed contributions are identified'],
    },
    {
      id: 'evaluation', name: 'Evaluation and impact', format: 'md', opens: ['question', 'requirements', 'outline', 'work', 'evidence', 'files'],
      goal: 'Explain how the activities lead to outputs, outcomes and longer-term benefits. Link each aim to an indicator, baseline, proposed target, data source, measurement schedule and responsible role. For a target stated as a rate, say how many observations it takes to show it. Explain the comparison, limitations, action if progress falls short, dissemination and sustainability after funding. Cite supporting evidence and label proposed targets separately from observed results.',
      checks: ['Each outcome has an observable measure and a feasible evaluation method', 'The impact case identifies beneficiaries, uncertainty and a plan for sharing results'],
    },
    {
      id: 'budget', name: 'Budget justification', format: 'md', opens: ['question', 'team', 'requirements', 'work', 'evaluation', 'files'],
      goal: 'Build a costed budget and narrative justification in the call’s currency and categories. Use supplied rates and documented assumptions. Leave unsupported amounts pending and show the formula and missing input. Give price ranges only when supplied or supported by a cited source. Add up estimates apart from confirmed amounts. Never substitute zero for an unknown cost or describe a partial total as complete.',
      page: [
        part('Cost breakdown', 'table', 'Period, aim, category, quantity or effort, rate, calculation, amount and source. Include evaluation and dissemination.'),
        part('Totals and limits', 'table', 'Reconcile yearly and overall direct costs, applicable indirect base and rate, cost share, request, cap and remaining margin. Label incomplete totals.'),
        part('Justification', 'cards', 'Explain why each cost is necessary, when it occurs, which deliverable it supports and whether the call permits it.'),
        part('To confirm', 'list', 'Rates, quotes, exclusions, partner contributions and approvals still needed. Identify a responsible role.', true),
      ],
      checks: ['Line items reconcile with period totals and the request where known', 'Every cost supports a planned activity', 'Unresolved rates and possible cap violations are visible'],
    },
    {
      id: 'draft', name: 'Draft', format: 'tex', skill: WRITING,
      opens: ['question', 'team', 'call', 'files', 'requirements', 'direction', 'outline', 'evidence', 'work', 'evaluation', 'budget'],
      goal: 'Write the full application narrative in the required order and format. Report survey percentages with item denominators. Distinguish exact results from approximations and state rounding precision. Connect need, significance, specific aims, approach, team, milestones, evaluation, impact and resources. Use every approved list of sources, compare the project by name with the closest work and products in them, and say in your remarks which sources you left out. Reconcile the narrative with the budget. Respect separate attachment and portal requirements. Unless the call forbids it, include a figure that shows the main parts and how they connect. Reviewers read these pages, so state what is decided and what will be done. Where only the applicant can supply a fact, leave a short blank in square brackets, such as [name of the lead engineer], and list every blank in your remarks. Leave the project summary or abstract out unless the call wants it inside this document, because the Summary step writes it. Never invent preliminary results, partners, endorsements or approvals.',
      checks: ['Required sections and length limits follow the call', 'The narrative, effort, timeline and budget agree', 'What the applicant still has to supply stands in short blanks and in the remarks, not as doubts in the narrative', 'Factual claims are sourced and proposed work is described as future work'],
    },
    {
      id: 'review', name: 'Panel review', format: 'review',
      opens: ['question', 'call', 'files', 'requirements', 'outline', 'evidence', 'work', 'evaluation', 'budget', 'draft'],
      goal: 'Read the draft as an independent panelist. Assess only this stage. Identify separately scheduled deliverables such as Summary as pending, without penalizing their absence here. Start with eligibility and potential rejection without review. Assess every published criterion using weights and scores only if supplied. Challenge significance, feasibility, team capacity, evaluation, value for money and fit. Locate each weakness in the draft, identify the applicable rule or criterion, and prioritize specific revisions by consequence.',
    },
    {
      id: 'proposal', name: 'Proposal', format: 'tex', skill: WRITING,
      opens: ['question', 'team', 'call', 'files', 'requirements', 'outline', 'evidence', 'work', 'evaluation', 'budget', 'draft', 'review'],
      goal: 'Revise the full proposal for the funder. Address mandatory panel concerns first. Use the call and evidence to resolve conflicting advice. Preserve approved scope, dates, staffing, amounts, corrected bylines and worked examples. Keep item denominators with survey percentages. Distinguish approximate from exact equalities and recheck all changed calculations. Reconcile aims, milestones, evaluation and budget throughout. Identify changed quantities, personnel, years and eligibility in your remarks. For NSF include all authors in publication order and complete publication details. Keep URLs in References Cited only. Begin the bibliography on a fresh page using a clearpage command. Leave the project summary or abstract to the Summary step unless the call wants it inside this document. Keep review commentary separate and make any applicant-dependent blanks unmistakable. Do not claim submission or sign on anyone’s behalf.',
      checks: ['The final text covers the call and stays within documented limits', 'Each major objection is resolved or identified as pending', 'Commitments and figures match the supporting materials'],
    },
    {
      id: 'summary', name: 'Summary', format: 'tex', opens: ['question', 'requirements', 'proposal', 'budget'], skill: WRITING, limit: { of: 'pages', most: 1 },
      goal: 'Preserve the project name, setting, comparison baseline and limits in the revised proposal. For NSF use Overview, Intellectual Merit and Broader Impacts. Write a standalone one-page summary in plain language. Follow any shorter abstract limit and required headings. Explain who benefits, why action is needed, the proposed work, how success will be measured and what changes if it works. Include amount and duration only if confirmed and appropriate. Exclude confidential details.',
      checks: ['The summary agrees with the final proposal', 'A reader outside the field can understand the need and expected benefit'],
    },
    {
      id: 'submission', name: 'Submission checklist', format: 'md',
      opens: ['question', 'team', 'call', 'files', 'requirements', 'evidence', 'work', 'evaluation', 'budget', 'review', 'proposal', 'summary'],
      goal: 'Audit the package against the call, the original brief and the approved sources. Compare the success criteria, baselines, roles, timing and costs across the plan, budget, proposal and summary. For each conflict quote both passages and identify the decision needed. Respect explicit corrections over older planning assumptions. Distinguish inaccessible inputs from missing documents. Do not infer corporate authorship from a website domain. Identify missing evidence and checks that require a rendered PDF, institutional approval or the portal. Do not submit anything.',
      page: [
        part('Readiness', 'text', 'Start with a status of Blocked, Needs clarification or Ready for applicant review. If blocked, list open issues in a Markdown table with columns Blocker, Owner and Evidence needed. Distinguish funder rules from local decisions. Keep unknown owners unassigned.'),
        part('Compliance matrix', 'table', 'Rule and call location, proposal section or separate file, status, owner and action. Include length, format, eligibility, attachments and budget.'),
        part('Panel concerns', 'table', 'Major concern, change in the proposal and any remaining risk.'),
        part('Submission schedule', 'timeline', 'Order the remaining tasks, responsible roles, sign-offs, portal validation, submission deadline with time zone and receipt check. Distinguish suggested dates from official dates.'),
        part('Applicant decisions', 'list', 'Missing signatures, letters, rates, certifications and other facts that only the team or institution can confirm.', true),
      ],
      checks: ['Every mandatory item has a status and location or next action', 'The checklist distinguishes missing documents from confirmed ones', 'The deadline and submission method agree with the call'],
    },
  ],
};

export const TEMPLATES: Template[] = [paper, grant];

const keyReviews = new Set(['plan', 'run', 'results', 'final', 'requirements', 'budget', 'proposal', 'summary', 'submission']);

/** The preview and proposed plan use exactly the same assignments. */
export function templateSteps(template: Template, level: ReviewLevel, hasFiles: boolean) {
  return template.steps.filter((s) => !(s.unlessFiles && hasFiles)).map((s) => {
    const extra = level === 'rigorous' || (level === 'standard' && keyReviews.has(s.id));
    const checked = s.format !== 'review' && s.format !== 'you' && (extra || wantsChecker(s.format, s.opens.includes('code')));
    return { ...s, checked };
  });
}
