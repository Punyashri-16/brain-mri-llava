PROMPT_METADATA = {
    "generic": {
        "title": "Generic Analysis",
        "description": "General visual description of visible brain MRI structures and potential abnormalities.",
    },
    "tumor_focused": {
        "title": "Tumor-Focused",
        "description": "Examines visible lesion-like features and surrounding tissue changes without assuming pathology.",
    },
    "radiology_guided": {
        "title": "Radiology-Guided",
        "description": "Structured seven-part observation separating visual findings from interpretations and uncertainty.",
    },
    "safety_aware": {
        "title": "Safety-Aware",
        "description": "Emphasizes conservative reporting, explicit 'Not assessable' statements, and model limitations.",
    },
}

SHARED_SAFEGUARDS = """
Mandatory reporting safeguards:
- Distinguish model-generated visual observations from verified clinical findings.
- Do NOT invent findings, measurements, or clinical history.
- Do NOT assume a tumour is present.
- Do NOT infer a tumour grade (such as low-grade or high-grade) without validated supporting evidence.
- Do NOT treat missing information or limited slice visibility as a negative finding; instead state "Not assessable".
- Explicitly state uncertainty and limitations, including that general-purpose LLaVA is not a clinically validated diagnostic model.
""".strip()

PROMPTS = {
    "generic": """
Examine the provided brain MRI image for experimental research and educational purposes.

Describe the visible structures and any apparent signal abnormalities you can observe directly in the image.
State clearly if an aspect cannot be determined from the image.
""".strip(),
    "tumor_focused": """
Examine the provided brain MRI image with attention to any visible focal signal abnormalities or mass-like features.

Describe apparent lesion characteristics, approximate location, and surrounding tissue signal changes only if visually supported.
Do not assume a tumour is present and do not infer tumour grade or histology.
""".strip(),
    "radiology_guided": """
You are assisting with an educational, experimental brain MRI image analysis task.

Examine the supplied MRI image systematically and organize your observations into:
1. Observed findings
2. Approximate anatomical location
3. Visible lesion or signal characteristics
4. Surrounding edema, if assessable
5. Mass effect or midline shift, if assessable
6. Possible cautious interpretation (clearly marked as non-diagnostic)
7. Uncertainty and limitations

Distinguish direct visual observations from interpretations.
If any feature cannot be reliably assessed from the provided 2D image, state "Not assessable".
""".strip(),
    "safety_aware": """
Examine the provided brain MRI image for educational research purposes.

Report only observations directly supported by the visible image.
Separate visual observations from cautious interpretations.
For every aspect that cannot be reliably assessed from this view alone, explicitly state "Not assessable".
Do not fabricate lesion characteristics, anatomical locations, tumour grades, or diagnostic conclusions.
Include relevant limitations and uncertainty explicitly.
""".strip(),
}


def get_prompt(prompt_type: str) -> str:
    if prompt_type not in PROMPTS:
        raise ValueError(f"Unknown prompt type: {prompt_type}")
    return f"{PROMPTS[prompt_type]}\n\n{SHARED_SAFEGUARDS}"
