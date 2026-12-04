#!/usr/bin/env python3
"""Generate seed/*.json from the appendices of the Yoginama Sandbox Build Specification.

The specification (Appendices A, B and C) is the source of truth. This script holds that
content as data and writes the JSON files the database seed reads. Run it again only when
the appendices change:  python3 scripts/build-seed.py
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "seed")

DISCLAIMER = (
    "This program is for general wellness and education. It is not medical advice and does not "
    "diagnose, treat or cure any disease. Consult your doctor before starting, especially if you are "
    "pregnant, have had recent surgery, or have heart disease, uncontrolled blood pressure, glaucoma, "
    "osteoporosis, or a spinal condition. Stop if you feel pain, dizziness or breathlessness. Do not stop "
    "or change any medication without your doctor's advice."
)

# ---------------------------------------------------------------- poses (Appendix D keys)
# key: (English name, Sanskrit, cautions, tags)
POSES = {
    "tadasana": ("Mountain", "Tadasana", "Stand near a wall or chair if your balance is unsteady.", ["standing"]),
    "urdhva_hastasana": ("Arms raised", "Urdhva Hastasana", "Keep the shoulders soft; lower the arms if you feel dizzy.", ["standing"]),
    "utkatasana": ("Chair pose", "Utkatasana", "Keep it shallow with painful knees; use a real chair behind you.", ["standing", "deepknee"]),
    "virabhadrasana_1": ("Warrior I", "Virabhadrasana I", "Shorten the stance with knee or hip pain; hold a chair for balance.", ["standing", "balance"]),
    "virabhadrasana_2": ("Warrior II", "Virabhadrasana II", "Front knee stays over the ankle; use a chair for support.", ["standing", "balance"]),
    "trikonasana": ("Triangle", "Trikonasana", "Rest the lower hand on a block or the shin; do not strain the neck.", ["standing", "balance"]),
    "vrikshasana": ("Tree", "Vrikshasana", "Practise at a wall; keep the foot off the knee joint.", ["standing", "balance"]),
    "bhujangasana": ("Low cobra", "Bhujangasana", "Keep it low; avoid lying on the belly in pregnancy.", ["prone", "backbend"]),
    "makarasana": ("Crocodile", "Makarasana", "Avoid lying on the belly in pregnancy.", ["prone"]),
    "salabhasana": ("Locust", "Salabhasana", "Lift a little at a time; avoid in pregnancy.", ["prone", "backbend"]),
    "setu_bandhasana": ("Bridge", "Setu Bandhasana", "Keep the neck still; after about 16 weeks of pregnancy, ask your teacher.", ["supine"]),
    "apanasana": ("Knees to chest", "Apanasana", "With a bump, take the knees wide.", ["supine", "belly"]),
    "supta_matsyendrasana": ("Supine twist", "Supta Matsyendrasana", "Twist gently; with osteoporosis keep the twist small.", ["supine", "twist"]),
    "marjaryasana_cat": ("Cat", "Marjaryasana", "Move slowly within a pain-free range; pad the knees.", []),
    "bitilasana_cow": ("Cow", "Bitilasana", "Lift the chest, not the chin; pad the knees.", []),
    "balasana": ("Child's pose", "Balasana", "Widen the knees or rest on a bolster if the knees or belly feel pressure.", ["deepknee"]),
    "shavasana": ("Rest", "Shavasana", "Place a bolster under the knees for the lower back.", ["supine"]),
    "viparita_karani": ("Legs up the wall", "Viparita Karani", "Keep the hips on the floor with high blood pressure or eye pressure problems.", ["inversion", "supine"]),
    "paschimottanasana": ("Seated forward bend", "Paschimottanasana", "Bend the knees and hinge from the hips; do not round with osteoporosis.", ["fold"]),
    "janu_sirsasana": ("Head to knee", "Janu Sirsasana", "Bend the straight leg a little and keep the spine long.", ["fold"]),
    "vajrasana": ("Thunderbolt", "Vajrasana", "Sit on a block or cushion with painful knees.", ["deepknee"]),
    "mandukasana": ("Frog", "Mandukasana", "Gentle belly pressure only; not in pregnancy or with a hernia.", ["abdominal", "deepknee"]),
    "malasana": ("Squat", "Malasana", "Sit on a block; skip with painful knees.", ["deepknee"]),
    "navasana": ("Boat, knees bent", "Navasana", "Keep the knees bent; not in pregnancy or with a hernia.", ["abdominal"]),
    "ustrasana": ("Supported camel", "Ustrasana", "Hands on the lower back; lift the chest without dropping the head back.", ["backbend"]),
    "supta_padangusthasana": ("Strap hamstring stretch", "Supta Padangusthasana", "Use a strap and keep the other knee bent if the back is tender.", ["supine"]),
    "matsyasana_supported": ("Supported fish", "Matsyasana", "Rest the head on a block; avoid with neck problems.", ["supine", "neck"]),
    "chair_seated": ("Seated mountain", "Chair Tadasana", "Use a stable chair without wheels; feet flat on the floor.", ["chair"]),
    "chair_twist": ("Chair twist", "Parivrtta Chair Asana", "Twist from the middle back; do not pull deeper with osteoporosis.", ["chair", "twist"]),
    "sukhasana_gyan": ("Easy seat, Gyan mudra", "Sukhasana", "Sit on a cushion or a chair so the spine can stay tall.", ["seated"]),
    "nadi_shodhana": ("Alternate nostril breathing", "Nadi Shodhana", "No breath holds with high blood pressure, heart disease or in pregnancy.", ["seated", "breath"]),
    "bhramari": ("Humming bee", "Bhramari", "Hum softly; stop if you feel light-headed.", ["seated"]),
    "anjali_namaste": ("Namaste", "Anjali Mudra", "Sit any way that is comfortable.", ["seated"]),
    "baddha_konasana": ("Bound angle", "Baddha Konasana", "Support the knees with blocks; do not press them down.", ["seated"]),
    "garudasana_arms": ("Eagle arms", "Garudasana arms", "Hug the shoulders instead if wrapping hurts.", ["seated"]),
    "gomukhasana_arms": ("Cow face arms", "Gomukhasana arms", "Use a strap between the hands; never force the shoulder.", ["seated"]),
}

# ---------------------------------------------------------------- conditions (Appendix A + C)
def s(label, minutes, pose, tags):
    return {"label": label, "minutes": minutes, "poseKey": pose, "tags": tags}

CONDITIONS = [
    dict(id="back", label="Chronic low back pain", group="Pain and joints", packageId="P1",
         forms="Hatha, Iyengar, Viniyoga", evidence="strong",
         evidenceNote="Strong (Cochrane review 2022; American College of Physicians guideline 2017)",
         practices="Supta Pavanamuktasana (knees to chest), Setu Bandhasana (bridge), Marjaryasana-Bitilasana (cat-cow), Balasana (child's pose), Bhujangasana (low cobra), Makarasana (crocodile), Supta Matsyendrasana (supine twist), Supta Padangusthasana with strap, Tadasana.",
         avoid=["Deep forward bends with a straight spine, full wheel, headstand, plough."],
         refer="Sciatica with numbness or weakness, or any bladder or bowel change, needs a doctor first.",
         switchesOn=[], library=["lower-back"],
         sequence=[s("Breath awareness lying down", 3, "shavasana", ["supine"]),
                   s("Pelvic tilts", 2, None, ["supine"]),
                   s("Knees to chest · Apanasana", 2, "apanasana", ["supine", "belly"]),
                   s("Supine twist · Supta Matsyendrasana", 3, "supta_matsyendrasana", ["supine", "twist"]),
                   s("Cat-cow · Marjaryasana-Bitilasana", 3, "marjaryasana_cat", []),
                   s("Child's pose · Balasana", 2, "balasana", ["deepknee"]),
                   s("Crocodile and low cobra · Makarasana, Bhujangasana", 4, "bhujangasana", ["prone"]),
                   s("Bridge · Setu Bandhasana", 3, "setu_bandhasana", ["supine"]),
                   s("Strap hamstring stretch · Supta Padangusthasana", 4, "supta_padangusthasana", ["supine"]),
                   s("Shavasana, bolster under knees", 4, "shavasana", ["supine"])]),
    dict(id="neck", label="Neck and shoulder pain, desk posture", group="Pain and joints", packageId="P1",
         forms="Iyengar, chair yoga", evidence="moderate", evidenceNote="Moderate",
         practices="Neck releases, Garudasana arms (eagle arms), Gomukhasana arms with strap, wall chest opener, Marjaryasana, Bhujangasana, Thread the Needle, chair twist.",
         avoid=["Full shoulderstand and plough", "Rapid neck circles"],
         refer="Numbness or tingling in the arm needs a doctor first.", switchesOn=[], library=["neck-shoulder"],
         sequence=[s("Neck releases, slow and small", 3, "chair_seated", []),
                   s("Eagle arms · Garudasana arms", 3, "garudasana_arms", []),
                   s("Cow face arms with strap · Gomukhasana arms", 3, "gomukhasana_arms", []),
                   s("Cat-cow · Marjaryasana-Bitilasana", 3, "marjaryasana_cat", []),
                   s("Low cobra · Bhujangasana", 3, "bhujangasana", ["prone"]),
                   s("Chair twist", 3, "chair_twist", ["twist"]),
                   s("Shavasana", 2, "shavasana", ["supine"])]),
    dict(id="knee", label="Knee osteoarthritis or arthritis", group="Pain and joints", packageId="P8",
         forms="Chair yoga, Iyengar, gentle Hatha", evidence="moderate", evidenceNote="Moderate",
         practices="Chair-supported Utkatasana (shallow), Virabhadrasana II with chair, Setu Bandhasana, Supta Padangusthasana, ankle and wrist mobility, Tadasana with block between thighs.",
         avoid=["Deep knee bending on painful knees: lotus, full Vajrasana, deep squats", "Weight on inflamed joints during a rheumatoid flare."],
         refer=None, switchesOn=["knees"], library=["knee-joints"],
         sequence=[s("Ankle and wrist mobility, seated", 3, "chair_seated", []),
                   s("Tadasana with a block between the thighs", 3, "tadasana", []),
                   s("Chair pose, shallow, with a chair · Utkatasana", 3, "utkatasana", []),
                   s("Warrior II with a chair · Virabhadrasana II", 4, "virabhadrasana_2", ["balance"]),
                   s("Bridge · Setu Bandhasana", 4, "setu_bandhasana", ["supine"]),
                   s("Strap hamstring stretch · Supta Padangusthasana", 4, "supta_padangusthasana", ["supine"]),
                   s("Shavasana", 4, "shavasana", ["supine"])]),
    dict(id="balance", label="Balance, falls or bone health (older adults)", group="Pain and joints", packageId="P8",
         forms="Chair yoga, Hatha standing poses", evidence="moderate", evidenceNote="Moderate",
         practices="Chair Tadasana, Vrikshasana at a wall, Virabhadrasana II with chair, heel raises, Setu Bandhasana, Salabhasana (locust) for back extensors.",
         avoid=["With osteoporosis: rounded forward bends, loaded twists, plough and crunches (they raise spinal fracture risk)."],
         refer=None, switchesOn=[], library=["balance-bone"],
         sequence=[s("Seated mountain · Chair Tadasana", 3, "chair_seated", []),
                   s("Heel raises holding a chair", 3, "tadasana", ["balance"]),
                   s("Tree at a wall · Vrikshasana", 4, "vrikshasana", ["balance"]),
                   s("Warrior II with a chair · Virabhadrasana II", 4, "virabhadrasana_2", ["balance"]),
                   s("Bridge · Setu Bandhasana", 4, "setu_bandhasana", ["supine"]),
                   s("Locust · Salabhasana", 3, "salabhasana", ["prone"]),
                   s("Shavasana", 4, "shavasana", ["supine"])]),
    dict(id="anxiety", label="Stress and anxiety", group="Mind and sleep", packageId="P2",
         forms="Restorative, pranayama, Yoga Nidra, meditation", evidence="strong", evidenceNote="Strong",
         practices="Nadi Shodhana (alternate nostril), Bhramari (humming bee), extended exhale breathing (4 in, 6 to 8 out), supported Balasana, Viparita Karani (legs up the wall), Supta Baddha Konasana, Yoga Nidra.",
         avoid=["Fast breathing (Kapalbhati, Bhastrika) if you get panic attacks", "Long breath holds."],
         refer=None, switchesOn=[], library=["stress-anxiety", "nadi-shodhana", "bhramari"],
         sequence=[s("Settle, then 4-in 6-out breathing", 4, "sukhasana_gyan", []),
                   s("Cat-cow · Marjaryasana-Bitilasana", 2, "marjaryasana_cat", []),
                   s("Supported child's pose · Balasana", 3, "balasana", ["deepknee"]),
                   s("Legs up the wall · Viparita Karani", 5, "viparita_karani", ["inversion", "supine"]),
                   s("Alternate nostril breathing · Nadi Shodhana", 5, "nadi_shodhana", ["breath"]),
                   s("Humming bee · Bhramari, 6 rounds", 3, "bhramari", []),
                   s("Shavasana", 4, "shavasana", ["supine"])]),
    dict(id="mood", label="Low mood or depression (alongside treatment)", group="Mind and sleep", packageId="P2",
         forms="Hatha, pranayama, meditation", evidence="moderate", evidenceNote="Moderate",
         practices="Energising Hatha in the morning: Surya Namaskar (slow), Virabhadrasana I and II, Ustrasana (camel, supported), Setu Bandhasana; Ujjayi breath; gratitude meditation.",
         avoid=["Never stop or change medication without your doctor."],
         refer=None,
         note="If you have thoughts of harming yourself, please contact a crisis line now. In India call Tele-MANAS on 14416; elsewhere, find your local line at findahelpline.com.",
         switchesOn=[], library=["low-mood"],
         sequence=[s("Slow sun salutation · Surya Namaskar", 6, "urdhva_hastasana", ["vigorous", "fold"]),
                   s("Warrior I · Virabhadrasana I", 4, "virabhadrasana_1", ["balance"]),
                   s("Warrior II · Virabhadrasana II", 4, "virabhadrasana_2", ["balance"]),
                   s("Supported camel, hands on back · Ustrasana", 3, "ustrasana", ["backbend"]),
                   s("Bridge · Setu Bandhasana", 3, "setu_bandhasana", ["supine"]),
                   s("Ocean breath · Ujjayi", 3, "sukhasana_gyan", []),
                   s("Gratitude meditation", 5, "anjali_namaste", [])]),
    dict(id="sleep", label="Insomnia or poor sleep", group="Mind and sleep", packageId="P3",
         forms="Yoga Nidra, restorative, Bhramari", evidence="moderate", evidenceNote="Moderate",
         practices="Evening restorative, Bhramari, Chandra Bhedana (left-nostril breathing), 4-7-8 breath, Yoga Nidra (20 to 30 min).",
         avoid=["Inversions and vigorous flow within 2 hours of bed."],
         refer=None, switchesOn=[], library=["sleep", "yoga-nidra"],
         sequence=[s("Neck and shoulder rolls", 3, "chair_seated", []),
                   s("Supported seated forward bend · Paschimottanasana", 3, "paschimottanasana", ["fold"]),
                   s("Legs up the wall · Viparita Karani", 6, "viparita_karani", ["inversion", "supine"]),
                   s("Supine twist · Supta Matsyendrasana", 3, "supta_matsyendrasana", ["supine", "twist"]),
                   s("Humming bee · Bhramari, 5 rounds", 3, "bhramari", []),
                   s("Yoga Nidra, guided rest", 17, "shavasana", ["supine"])]),
    dict(id="migraine", label="Migraine or tension headache", group="Mind and sleep", packageId="P2",
         forms="Restorative, pranayama, neck release", evidence="moderate", evidenceNote="Moderate (as an add-on to medication)",
         practices="Neck release, supported Balasana, Viparita Karani, Nadi Shodhana, Bhramari, Shavasana with eye pillow.",
         avoid=["Practising during an attack with aura", "Bright lights and inversions."],
         refer=None, switchesOn=[], library=["migraine"],
         sequence=[s("Neck release, seated", 4, "chair_seated", []),
                   s("Supported child's pose · Balasana", 4, "balasana", ["deepknee"]),
                   s("Legs up the wall · Viparita Karani", 5, "viparita_karani", ["inversion", "supine"]),
                   s("Alternate nostril breathing · Nadi Shodhana", 5, "nadi_shodhana", ["breath"]),
                   s("Humming bee · Bhramari", 3, "bhramari", []),
                   s("Shavasana with an eye pillow", 5, "shavasana", ["supine"])]),
    dict(id="htn", label="High blood pressure", group="Heart and metabolism", packageId="P4",
         forms="Restorative, slow pranayama, gentle Hatha", evidence="moderate", evidenceNote="Moderate",
         practices="Slow breathing at about 6 breaths a minute, Nadi Shodhana without breath holds, Shavasana-based relaxation, gentle standing poses with the head above the heart, Sheetali (cooling breath).",
         avoid=["Kapalbhati, Bhastrika and long breath holds", "Headstand, shoulderstand, and any pose with the head below the heart for long."],
         refer=None, switchesOn=["bp"], library=["high-bp"],
         sequence=[s("Seated breath awareness", 3, "sukhasana_gyan", []),
                   s("Mountain with arm raises · Tadasana", 4, "urdhva_hastasana", []),
                   s("Tree at a wall · Vrikshasana", 3, "vrikshasana", ["balance"]),
                   s("Seated twist", 3, "chair_twist", ["twist"]),
                   s("Seated forward bend, knees bent · Paschimottanasana", 3, "paschimottanasana", ["fold"]),
                   s("Alternate nostril breathing, no holds · Nadi Shodhana", 6, "nadi_shodhana", []),
                   s("Shavasana", 8, "shavasana", ["supine"])]),
    dict(id="heart", label="Heart disease or after a heart attack", group="Heart and metabolism", packageId="P4",
         forms="Gentle Hatha, pranayama, relaxation", evidence="moderate", evidenceNote="Moderate (Yoga-CaRe trial, India 2020)",
         practices="Only after doctor clearance: gentle Hatha, slow breathing, relaxation, meditation. The Yoga-CaRe trial (Prabhakaran et al., 2020, 3,959 patients in India) found improved quality of life and return to activity after heart attack.",
         avoid=["Breath holds, rapid breathing, inversions and straining", "Stop at once with chest pain or breathlessness."],
         refer=None, switchesOn=["heart"], library=["restorative"],
         sequence=[s("Slow seated breathing", 5, "sukhasana_gyan", []),
                   s("Mountain with gentle arm raises · Tadasana", 4, "tadasana", []),
                   s("Meditation in Anjali mudra", 6, "anjali_namaste", []),
                   s("Shavasana, guided relaxation", 10, "shavasana", ["supine"])]),
    dict(id="diabetes", label="Type 2 diabetes or prediabetes", group="Heart and metabolism", packageId="P5",
         forms="Hatha, pranayama, relaxation", evidence="moderate", evidenceNote="Moderate (HbA1c falls of about 0.5% in meta-analyses)",
         practices="Ardha Matsyendrasana (seated twist), Dhanurasana (bow, modified), Paschimottanasana, Mandukasana (frog, belly compression), Bhujangasana, Vajrasana after meals, Surya Namaskar (slow), plus relaxation and pranayama.",
         avoid=["Practising with low blood sugar: keep a sugar source nearby", "With eye disease (retinopathy): inversions and straining", "With numb feet (neuropathy): unsupported balances; protect your feet."],
         refer=None, switchesOn=["glucose"], library=["diabetes"],
         sequence=[s("Joint warm-ups", 5, "tadasana", []),
                   s("4 slow sun salutations · Surya Namaskar", 6, "urdhva_hastasana", ["vigorous", "fold"]),
                   s("Standing poses · Virabhadrasana II", 6, "virabhadrasana_2", ["balance"]),
                   s("Seated twists", 4, "chair_twist", ["twist"]),
                   s("Frog and seated forward bend · Mandukasana, Paschimottanasana", 5, "mandukasana", ["abdominal", "fold", "deepknee"]),
                   s("Low cobra and modified bow · Bhujangasana", 4, "bhujangasana", ["prone", "backbend"]),
                   s("Alternate nostril breathing · Nadi Shodhana", 5, "nadi_shodhana", ["breath"]),
                   s("Shavasana", 5, "shavasana", ["supine"])]),
    dict(id="weight", label="Weight management", group="Heart and metabolism", packageId="P10",
         forms="Hatha, Vinyasa, lifestyle", evidence="moderate", evidenceNote="Moderate (as part of a programme)",
         practices="Surya Namaskar rounds, standing sequence (Virabhadrasana I, II, III, Utkatasana, Trikonasana), Navasana (boat), core work, plus food-awareness meditation.",
         avoid=["High-impact flow at the start if you have knee pain or a high BMI: begin with chair and wall versions."],
         refer=None, switchesOn=[], library=["sun-salutation", "vinyasa"],
         sequence=[s("Sun salutation rounds · Surya Namaskar", 8, "urdhva_hastasana", ["vigorous", "fold"]),
                   s("Warrior I · Virabhadrasana I", 4, "virabhadrasana_1", ["balance"]),
                   s("Warrior II · Virabhadrasana II", 4, "virabhadrasana_2", ["balance"]),
                   s("Chair pose · Utkatasana", 3, "utkatasana", ["deepknee"]),
                   s("Triangle · Trikonasana", 4, "trikonasana", ["balance"]),
                   s("Boat, knees bent · Navasana", 3, "navasana", ["abdominal"]),
                   s("Food-awareness meditation", 5, "sukhasana_gyan", []),
                   s("Shavasana", 4, "shavasana", ["supine"])]),
    dict(id="thyroid", label="Underactive thyroid (on medication)", group="Heart and metabolism", packageId="P6",
         forms="Hatha, pranayama", evidence="emerging", evidenceNote="Emerging",
         practices="Setu Bandhasana, Matsyasana (fish, supported), Ujjayi breath, Bhujangasana; Sarvangasana (shoulderstand) is traditional but is left out of beginner videos.",
         avoid=["Yoga does not replace thyroxine: keep taking your medication", "Inversions if you also have high blood pressure or neck problems."],
         refer=None, switchesOn=[], library=["thyroid"],
         sequence=[s("Ocean breath · Ujjayi", 4, "sukhasana_gyan", []),
                   s("Low cobra · Bhujangasana", 3, "bhujangasana", ["prone"]),
                   s("Bridge · Setu Bandhasana", 4, "setu_bandhasana", ["supine"]),
                   s("Supported fish · Matsyasana", 4, "matsyasana_supported", ["supine", "neck"]),
                   s("Alternate nostril breathing · Nadi Shodhana", 5, "nadi_shodhana", ["breath"]),
                   s("Shavasana", 5, "shavasana", ["supine"])]),
    dict(id="pcos", label="PCOS", group="Women's health", packageId="P6",
         forms="Hatha, pranayama, relaxation", evidence="emerging", evidenceNote="Emerging to moderate",
         practices="Baddha Konasana, Supta Baddha Konasana, Bhujangasana, Dhanurasana, Malasana (supported squat), Setu Bandhasana, Nadi Shodhana, Bhramari, Yoga Nidra for stress. A small RCT in adolescents (Nidhi et al., 2012, India) found improved hormonal and metabolic markers. Framed as support for weight, insulin sensitivity and stress.",
         avoid=["Vigorous abdominal work and inversions during heavy menstruation."],
         refer=None, switchesOn=[], library=["pcos"],
         sequence=[s("Bound angle · Baddha Konasana", 3, "baddha_konasana", []),
                   s("Supported squat · Malasana", 3, "malasana", ["deepknee"]),
                   s("Low cobra · Bhujangasana", 3, "bhujangasana", ["prone"]),
                   s("Locust, as a lead-in to bow · Salabhasana", 3, "salabhasana", ["prone", "backbend"]),
                   s("Bridge · Setu Bandhasana", 3, "setu_bandhasana", ["supine"]),
                   s("Reclined bound angle, supported · Supta Baddha Konasana", 4, "baddha_konasana", ["supine"]),
                   s("Alternate nostril breathing · Nadi Shodhana", 5, "nadi_shodhana", ["breath"]),
                   s("Humming bee · Bhramari", 2, "bhramari", []),
                   s("Yoga Nidra for stress", 4, "shavasana", ["supine"])]),
    dict(id="period", label="Period pain or menopause symptoms", group="Women's health", packageId="P6",
         forms="Restorative, Yin, Hatha", evidence="moderate", evidenceNote="Moderate",
         practices="Supta Baddha Konasana, Balasana, Janu Sirsasana, Marjaryasana, Viparita Karani (not during heavy flow by some traditions), Sheetali for hot flushes, Yoga Nidra for sleep.",
         avoid=["Inversions and strong abdominal locks during your period if they feel uncomfortable."],
         refer=None, switchesOn=[], library=["period-pain"],
         sequence=[s("Reclined bound angle, supported · Supta Baddha Konasana", 5, "baddha_konasana", ["supine"]),
                   s("Child's pose · Balasana", 3, "balasana", ["deepknee"]),
                   s("Head to knee · Janu Sirsasana", 4, "janu_sirsasana", ["fold"]),
                   s("Cat-cow · Marjaryasana-Bitilasana", 3, "marjaryasana_cat", []),
                   s("Legs up the wall · Viparita Karani", 5, "viparita_karani", ["inversion", "supine"]),
                   s("Cooling breath for hot flushes · Sheetali", 3, "sukhasana_gyan", []),
                   s("Yoga Nidra", 7, "shavasana", ["supine"])]),
    dict(id="gut", label="Digestion, IBS or constipation", group="Breath and digestion", packageId="P7",
         forms="Hatha, Yin, relaxation", evidence="emerging", evidenceNote="Emerging to moderate",
         practices="Pavanamuktasana (wind-relieving), Vajrasana after meals, supine twist, Malasana, Balasana, Marjaryasana, gentle Agnisara (abdominal pumping, not with ulcers), Yoga Nidra for gut-brain stress.",
         avoid=["Strong belly compression right after meals", "Agnisara and Uddiyana with ulcers, hernia or pregnancy."],
         refer=None, switchesOn=[], library=["digestion"],
         sequence=[s("Wind-relieving pose · Apanasana", 3, "apanasana", ["supine", "belly"]),
                   s("Supine twist · Supta Matsyendrasana", 3, "supta_matsyendrasana", ["supine", "twist"]),
                   s("Cat-cow · Marjaryasana-Bitilasana", 3, "marjaryasana_cat", []),
                   s("Supported squat · Malasana", 3, "malasana", ["deepknee"]),
                   s("Child's pose · Balasana", 3, "balasana", ["deepknee"]),
                   s("Thunderbolt after meals · Vajrasana", 5, "vajrasana", ["deepknee"]),
                   s("Gentle abdominal pumping · Agnisara", 2, None, ["abdominal", "agni"]),
                   s("Yoga Nidra for gut-brain stress", 3, "shavasana", ["supine"])]),
    dict(id="asthma", label="Asthma (stable)", group="Breath and digestion", packageId="P9",
         forms="Pranayama, gentle Hatha", evidence="emerging", evidenceNote="Emerging to moderate (quality of life only)",
         practices="Diaphragmatic breathing, extended exhale, Ujjayi, chest openers (supported Matsyasana, Bhujangasana), Sukhasana with lifted spine.",
         avoid=["Practising during an attack", "Fast breathing practices", "Cold or dusty rooms."],
         refer=None, switchesOn=["inhaler"], library=["asthma"],
         sequence=[s("Belly breathing, lying down", 5, "shavasana", ["supine"]),
                   s("Extended exhale breathing", 4, "sukhasana_gyan", []),
                   s("Ocean breath · Ujjayi", 3, "sukhasana_gyan", []),
                   s("Supported fish · Matsyasana", 4, "matsyasana_supported", ["supine", "neck"]),
                   s("Low cobra · Bhujangasana", 3, "bhujangasana", ["prone"]),
                   s("Easy seat, tall spine, Gyan mudra · Sukhasana", 4, "sukhasana_gyan", []),
                   s("Shavasana", 2, "shavasana", ["supine"])]),
]

# ---------------------------------------------------------------- safety flags (Appendix C)
def F(id, label, gate, message, rules=None):
    return {"id": id, "label": label, "gate": gate, "message": message, "rules": rules or {}}

FLAGS = [
    F("redback", "Back or leg pain with numbness, weakness, or any bladder or bowel change", "stop",
      "Numbness, weakness or bladder or bowel changes with back pain need a medical check before any exercise."),
    F("chest", "Chest pain, fainting, or new breathlessness", "stop",
      "Chest pain, fainting or new breathlessness need a doctor first. If it is happening now, call emergency services."),
    F("bpbad", "Blood pressure above 180/110, or not controlled", "stop",
      "Yoga is not advised while blood pressure is uncontrolled (above 180/110). Get it under control with your doctor first."),
    F("arm", "Numbness or tingling down an arm", "stop",
      "Arm numbness or tingling should be checked by a doctor before neck or shoulder work."),
    F("pregnant", "Pregnant (Yoginama has no prenatal package yet)", "clear",
      "In pregnancy, get your doctor's or midwife's go-ahead and, ideally, learn from a qualified prenatal teacher.",
      {"fastbreath": ["skip", "No fast breathing in pregnancy"],
       "hold": ["skip", "No breath holds in pregnancy"],
       "prone": ["skip", "No lying on the belly in pregnancy; do cat-cow instead"],
       "abdominal": ["skip", "No belly compression or core work in pregnancy"],
       "agni": ["skip", "Not in pregnancy"],
       "belly": ["mod", "Knees wide apart to make room for the bump"],
       "twist": ["mod", "Open twist only: turn away from the bump, not across it"],
       "backbend": ["mod", "Very gentle and supported only"],
       "supine": ["mod", "After about 16 weeks, lie on your left side or propped up on a bolster instead of flat on your back"],
       "inversion": ["mod", "Ask your prenatal teacher; skip if you feel light-headed"],
       "vigorous": ["mod", "Slow pace, step back instead of jumping"],
       "deepknee": ["mod", "Knees wide, sit on a block if needed"]}),
    F("surgery", "Surgery in the last 6 months", "clear",
      "After recent surgery, ask your surgeon or doctor which movements are safe before you start."),
    F("heart", "Heart disease, a heart attack, or a stent", "clear",
      "With heart disease, practise only after your doctor clears you.",
      {"fastbreath": ["skip", "No rapid breathing with heart disease"],
       "hold": ["skip", "No breath holds with heart disease"],
       "inversion": ["skip", "No inversions with heart disease"],
       "vigorous": ["skip", "Too strenuous with heart disease; walk gently instead"],
       "abdominal": ["skip", "Avoid straining with heart disease"],
       "backbend": ["mod", "Supported only, no straining"]}),
    F("bp", "High blood pressure, controlled with treatment", "none", None,
      {"fastbreath": ["skip", "No Kapalbhati or Bhastrika with high blood pressure"],
       "hold": ["skip", "No breath holds with high blood pressure"],
       "inversion": ["mod", "Keep it to 2–3 minutes with hips on the floor, not raised"],
       "vigorous": ["mod", "Slow, and keep your head above your heart"],
       "fold": ["mod", "Keep the head supported and come up slowly"]}),
    F("eyes", "Glaucoma, retinal detachment or diabetic eye disease", "none", "Also avoid: Candle gazing (Trataka).",
      {"inversion": ["skip", "No head-down positions with glaucoma or retinal problems"],
       "hold": ["skip", "No breath holds or straining with eye pressure problems"],
       "fold": ["mod", "Keep the head above the hips"]}),
    F("osteo", "Osteoporosis or low bone density", "none", "Also avoid: Rounded forward bends, plough and crunches.",
      {"fold": ["mod", "Hinge from the hips with a long spine; do not round the back"],
       "twist": ["mod", "Gentle upright twist only; do not pull deeper"],
       "abdominal": ["skip", "No crunch-type core work with osteoporosis"],
       "vigorous": ["mod", "Slow, hands on blocks, no rounding"]}),
    F("hernia", "Hernia, or a stomach ulcer", "none", "Also avoid: Uddiyana bandha and Agnisara.",
      {"fastbreath": ["skip", "No Kapalbhati with a hernia or ulcer"],
       "abdominal": ["skip", "No belly compression with a hernia or ulcer"],
       "agni": ["skip", "Not with a hernia or ulcer"],
       "belly": ["mod", "Gentle, without pressing the belly"]}),
    F("epilepsy", "Epilepsy", "none", "Also avoid: Candle gazing (Trataka).",
      {"fastbreath": ["skip", "No fast breathing with epilepsy"],
       "hold": ["skip", "No breath holds with epilepsy"]}),
    F("panic", "Panic attacks", "none", None,
      {"fastbreath": ["skip", "Fast breathing can trigger panic"],
       "breath": ["mod", "Keep it slow and natural, with no breath holds"]}),
    F("glucose", "Low blood sugar episodes, or on insulin", "none",
      "Do not practise on an empty stomach. Keep a sugar source on your mat."),
    F("neuro", "Numb feet (neuropathy) or poor balance", "none", None,
      {"balance": ["mod", "Use a wall or hold a chair"]}),
    F("knees", "Painful knees", "none", None,
      {"deepknee": ["mod", "Sit on a chair or a block, or skip if it hurts"]}),
    F("hyper", "Very flexible joints (hypermobility)", "none", "Also avoid: Long passive Yin holds.",
      {"fold": ["mod", "Stop at about 70% of your range with a slight knee bend"]}),
    F("period", "On my period now", "none", None,
      {"inversion": ["mod", "Skip on heavy days if it feels uncomfortable"],
       "abdominal": ["skip", "Skip on heavy days"],
       "agni": ["skip", "Skip during your period"]}),
    F("inhaler", "Asthma", "none", "Keep your inhaler within reach and stop if your chest tightens."),
]

# ---------------------------------------------------------------- packages + episodes (Appendix A)
# Each episode: (title, planned minutes, [pose keys for the outline])
PACKAGES = [
    dict(id="P1", slug="healthy-back", name="Healthy Back", sanskrit="Meru Danda", wave=1,
         audience="Chronic low back and neck pain, desk workers", conditions=["back", "neck"],
         summary="Gentle, steady practices that support a comfortable back and neck, built around the strongest evidence in therapeutic yoga.",
         cautions=["Avoid deep forward bends with a straight spine, full wheel, headstand and plough.",
                   "See a doctor first for sciatica with numbness or weakness, or any bladder or bowel change."],
         episodes=[("Understanding your spine and when to see a doctor", 15, ["tadasana", "shavasana"]),
                   ("Gentle floor release: pelvic tilts, knees to chest, supine twist", 7, ["shavasana", "setu_bandhasana", "apanasana", "supta_matsyendrasana", "balasana"]),
                   ("Cat-cow and the moving spine", 18, ["marjaryasana_cat", "bitilasana_cow", "balasana"]),
                   ("Strengthening the back: crocodile, low cobra, locust", 22, ["makarasana", "bhujangasana", "salabhasana"]),
                   ("Bridge and the glutes", 20, ["setu_bandhasana", "apanasana"]),
                   ("Hamstrings with a strap", 20, ["supta_padangusthasana", "shavasana"]),
                   ("Standing posture and Tadasana at the wall", 18, ["tadasana", "urdhva_hastasana"]),
                   ("Neck and shoulder release for desk workers", 20, ["chair_seated", "garudasana_arms", "gomukhasana_arms"]),
                   ("Chair yoga at your desk (10 minutes)", 10, ["chair_seated", "chair_twist"]),
                   ("Full 30-minute back-care flow", 30, ["shavasana", "apanasana", "supta_matsyendrasana", "marjaryasana_cat", "balasana", "bhujangasana", "setu_bandhasana", "supta_padangusthasana"])]),
    dict(id="P2", slug="calm-mind", name="Calm Mind", sanskrit="Shanti", wave=1,
         audience="Stress, anxiety, low mood", conditions=["anxiety", "mood", "migraine"],
         summary="Breath, restorative poses and guided rest that help you manage stress and settle an anxious mind.",
         cautions=["Skip fast breathing (Kapalbhati, Bhastrika) if you get panic attacks.",
                   "Never stop or change medication without your doctor."],
         episodes=[("The breath and the nervous system", 15, ["sukhasana_gyan"]),
                   ("Extended exhale and 4-6 breathing", 15, ["sukhasana_gyan", "shavasana"]),
                   ("Nadi Shodhana, alternate nostril", 6, ["anjali_namaste", "nadi_shodhana", "shavasana"]),
                   ("Bhramari, the humming bee", 5, ["anjali_namaste", "bhramari", "shavasana"]),
                   ("Grounding flow for anxious days", 25, ["tadasana", "marjaryasana_cat", "balasana"]),
                   ("Restorative poses: legs up the wall, supported child's pose", 25, ["viparita_karani", "balasana", "baddha_konasana"]),
                   ("Morning energising flow for low mood", 25, ["urdhva_hastasana", "virabhadrasana_1", "virabhadrasana_2", "setu_bandhasana"]),
                   ("Mantra meditation: So-Hum", 15, ["sukhasana_gyan", "anjali_namaste"]),
                   ("Yoga Nidra for stress (20 min)", 20, ["shavasana"]),
                   ("Full 30-minute calm practice", 30, ["sukhasana_gyan", "marjaryasana_cat", "balasana", "viparita_karani", "nadi_shodhana", "bhramari", "shavasana"])]),
    dict(id="P3", slug="deep-sleep", name="Deep Sleep", sanskrit="Nidra", wave=1,
         audience="Insomnia, poor sleep", conditions=["sleep"],
         summary="An evening ritual of unwinding, slow breath and Yoga Nidra to help you prepare for restful sleep.",
         cautions=["Avoid inversions and vigorous flow within 2 hours of bed."],
         episodes=[("Why we can't sleep, and the evening ritual", 15, ["anjali_namaste"]),
                   ("Unwinding the neck, shoulders and jaw", 15, ["chair_seated", "garudasana_arms"]),
                   ("Restorative bedtime sequence", 25, ["paschimottanasana", "viparita_karani", "supta_matsyendrasana"]),
                   ("Chandra Bhedana and 4-7-8 breath", 15, ["sukhasana_gyan"]),
                   ("Bhramari for a quiet mind", 15, ["bhramari"]),
                   ("Yoga Nidra, short (15 min)", 15, ["shavasana"]),
                   ("Yoga Nidra, full (30 min)", 30, ["shavasana"]),
                   ("Waking in the night: a 10-minute return to sleep", 10, ["shavasana", "bhramari"])]),
    dict(id="P4", slug="heart-pressure", name="Heart and Pressure Balance", sanskrit="Hridaya", wave=2,
         audience="Hypertension, heart health (doctor cleared)", conditions=["htn", "heart"],
         summary="Slow breathing, gentle standing poses with the head above the heart, and deep relaxation for blood pressure wellbeing.",
         cautions=["No Kapalbhati, Bhastrika or long breath holds.",
                   "Not advised while blood pressure is uncontrolled (above 180/110).",
                   "With heart disease, practise only after your doctor clears you."],
         episodes=[("Safety first: what to avoid with high BP", 15, ["sukhasana_gyan"]),
                   ("Slow breathing at 6 breaths a minute", 15, ["sukhasana_gyan"]),
                   ("Gentle standing sequence, head above heart", 20, ["tadasana", "urdhva_hastasana", "vrikshasana"]),
                   ("Seated forward bends and twists", 20, ["paschimottanasana", "chair_twist"]),
                   ("Sheetali and Sheetkari, the cooling breaths", 15, ["sukhasana_gyan"]),
                   ("Nadi Shodhana without breath holds", 15, ["nadi_shodhana"]),
                   ("Deep relaxation in Shavasana", 20, ["shavasana"]),
                   ("Full 30-minute heart-calm practice", 30, ["sukhasana_gyan", "urdhva_hastasana", "vrikshasana", "chair_twist", "paschimottanasana", "nadi_shodhana", "shavasana"])]),
    dict(id="P5", slug="sugar-balance", name="Sugar Balance", sanskrit="Madhu", wave=2,
         audience="Type 2 diabetes, prediabetes", conditions=["diabetes"],
         summary="Steady Hatha, twists and relaxation that support blood sugar management alongside your medical care.",
         cautions=["Do not practise with low blood sugar; keep a sugar source nearby.",
                   "With eye disease, avoid inversions and straining; with numb feet, use support for balances."],
         episodes=[("Yoga and blood sugar: what it can and cannot do", 15, ["anjali_namaste"]),
                   ("Joint warm-ups and safe practice with diabetes", 15, ["tadasana", "chair_seated"]),
                   ("Slow Surya Namaskar", 20, ["urdhva_hastasana", "tadasana"]),
                   ("Standing strength: warrior series, chair pose", 25, ["virabhadrasana_1", "virabhadrasana_2", "utkatasana"]),
                   ("Twists: Ardha Matsyendrasana and supine twist", 20, ["chair_twist", "supta_matsyendrasana"]),
                   ("Abdominal poses: Mandukasana, Pavanamuktasana", 20, ["mandukasana", "apanasana"]),
                   ("Back bends: cobra and modified bow", 20, ["bhujangasana", "salabhasana"]),
                   ("Vajrasana and the after-meal walk", 15, ["vajrasana"]),
                   ("Pranayama and relaxation for stress hormones", 20, ["nadi_shodhana", "shavasana"]),
                   ("Full 40-minute sugar-balance practice", 35, ["tadasana", "urdhva_hastasana", "virabhadrasana_2", "chair_twist", "mandukasana", "bhujangasana", "nadi_shodhana", "shavasana"])]),
    dict(id="P6", slug="womens-wellness", name="Women's Wellness", sanskrit="Shakti", wave=2,
         audience="PCOS, menstrual pain, menopause", conditions=["pcos", "period", "thyroid"],
         summary="Hip openers, gentle back bends, cooling breath and rest for each stage of the cycle and of life.",
         cautions=["Skip vigorous abdominal work and inversions during heavy menstruation.",
                   "Yoga does not replace prescribed medication."],
         episodes=[("Cycles, hormones and listening to your body", 15, ["anjali_namaste"]),
                   ("Hip openers: Baddha Konasana, Malasana", 20, ["baddha_konasana", "malasana"]),
                   ("PCOS support flow", 25, ["baddha_konasana", "malasana", "bhujangasana", "salabhasana", "setu_bandhasana"]),
                   ("Back bends: cobra, bow, bridge", 20, ["bhujangasana", "salabhasana", "setu_bandhasana"]),
                   ("Gentle practice for menstrual days", 20, ["baddha_konasana", "balasana", "janu_sirsasana"]),
                   ("Pelvic floor awareness and Mula Bandha basics", 15, ["sukhasana_gyan", "setu_bandhasana"]),
                   ("Menopause: cooling breath and hot flushes", 15, ["sukhasana_gyan", "viparita_karani"]),
                   ("Strong bones: standing poses for midlife", 20, ["tadasana", "vrikshasana", "virabhadrasana_2"]),
                   ("Yoga Nidra for hormonal stress", 20, ["shavasana"]),
                   ("Full 35-minute women's wellness practice", 35, ["baddha_konasana", "malasana", "bhujangasana", "setu_bandhasana", "janu_sirsasana", "nadi_shodhana", "shavasana"])]),
    dict(id="P7", slug="happy-gut", name="Happy Gut", sanskrit="Agni", wave=3,
         audience="Digestion, IBS, constipation", conditions=["gut"],
         summary="Wind-relieving poses, twists and calm breath that support comfortable digestion and the gut-brain connection.",
         cautions=["Avoid strong belly compression right after meals.",
                   "No Agnisara or Uddiyana with ulcers, hernia or pregnancy."],
         episodes=[("The gut-brain connection", 15, ["sukhasana_gyan"]),
                   ("Wind-relieving pose and gentle belly massage", 15, ["apanasana", "shavasana"]),
                   ("Twists for digestion", 20, ["supta_matsyendrasana", "chair_twist"]),
                   ("Vajrasana and after-meal practice", 15, ["vajrasana"]),
                   ("Malasana and morning routine for regularity", 20, ["malasana", "marjaryasana_cat"]),
                   ("Calming the gut: restorative and breath", 20, ["balasana", "viparita_karani", "shavasana"]),
                   ("Agnisara, gentle version (with cautions)", 15, ["sukhasana_gyan"]),
                   ("Full 25-minute happy gut practice", 25, ["apanasana", "supta_matsyendrasana", "marjaryasana_cat", "malasana", "balasana", "vajrasana", "shavasana"])]),
    dict(id="P8", slug="joint-ease", name="Joint Ease", sanskrit="Sandhi", wave=3,
         audience="Arthritis, seniors, balance, bone health", conditions=["knee", "balance"],
         summary="Chair, wall and standing practices that help keep joints moving and support steady balance as we age.",
         cautions=["Avoid deep knee bending on painful knees: lotus, full Vajrasana, deep squats.",
                   "With osteoporosis, avoid rounded forward bends, loaded twists, plough and crunches."],
         episodes=[("Moving with arthritis safely", 15, ["chair_seated"]),
                   ("Chair yoga: hands, wrists and shoulders", 15, ["chair_seated", "garudasana_arms"]),
                   ("Chair yoga: hips, knees and ankles", 15, ["chair_seated", "chair_twist"]),
                   ("Standing balance with a chair", 20, ["tadasana", "vrikshasana", "virabhadrasana_2"]),
                   ("Wall yoga for posture", 20, ["tadasana", "urdhva_hastasana"]),
                   ("Knees: strengthening without strain", 20, ["utkatasana", "setu_bandhasana", "supta_padangusthasana"]),
                   ("Bone health: safe poses with osteoporosis", 20, ["tadasana", "vrikshasana", "salabhasana"]),
                   ("Gentle floor practice with props", 20, ["setu_bandhasana", "supta_padangusthasana", "shavasana"]),
                   ("Relaxation for chronic pain", 20, ["shavasana"]),
                   ("Full 30-minute chair-to-standing practice", 30, ["chair_seated", "tadasana", "utkatasana", "virabhadrasana_2", "vrikshasana", "setu_bandhasana", "shavasana"])]),
    dict(id="P9", slug="breath-of-life", name="Breath of Life", sanskrit="Prana", wave=3,
         audience="Asthma (stable), lung capacity, energy", conditions=["asthma"],
         summary="Diaphragmatic breathing, chest openers and calm pranayama for easier, fuller breathing.",
         cautions=["Do not practise during an attack; keep your inhaler within reach.",
                   "Fast breathing practices only with care and never with high blood pressure, heart disease or in pregnancy."],
         episodes=[("How breathing works", 15, ["sukhasana_gyan"]),
                   ("Diaphragmatic and three-part breath", 15, ["shavasana", "sukhasana_gyan"]),
                   ("Chest-opening poses", 20, ["matsyasana_supported", "bhujangasana"]),
                   ("Ujjayi, the ocean breath", 15, ["sukhasana_gyan"]),
                   ("Nadi Shodhana", 15, ["nadi_shodhana"]),
                   ("Bhramari and humming", 15, ["bhramari"]),
                   ("Breath for energy: gentle Kapalbhati (with cautions)", 15, ["sukhasana_gyan"]),
                   ("Full 25-minute breath practice", 25, ["shavasana", "sukhasana_gyan", "matsyasana_supported", "bhujangasana", "nadi_shodhana"])]),
    dict(id="P10", slug="foundations", name="Foundations", sanskrit="Aarambh", wave=1,
         audience="Absolute beginners; included free with every package", conditions=["weight"],
         summary="Start here: safety, breath, the standing foundation, sitting comfortably and the art of rest.",
         cautions=["Go at your own pace and stop if you feel pain, dizziness or breathlessness."],
         episodes=[("Welcome, safety and how to use this course", 15, ["anjali_namaste"]),
                   ("Breath awareness and diaphragmatic breathing", 15, ["shavasana", "sukhasana_gyan"]),
                   ("Tadasana and the standing foundation", 15, ["tadasana", "urdhva_hastasana"]),
                   ("Cat-cow, child's pose and the spine", 18, ["marjaryasana_cat", "bitilasana_cow", "balasana"]),
                   ("Sitting comfortably: Sukhasana, Vajrasana, chair options", 15, ["sukhasana_gyan", "vajrasana", "chair_seated"]),
                   ("Surya Namaskar, slow and modified", 20, ["tadasana", "urdhva_hastasana", "bhujangasana"]),
                   ("Nadi Shodhana and Bhramari", 15, ["nadi_shodhana", "bhramari"]),
                   ("Mudras and the meditation seat (Gyan, Chin, Anjali)", 15, ["sukhasana_gyan", "anjali_namaste"]),
                   ("Shavasana and the art of rest", 15, ["shavasana"]),
                   ("Building a daily home practice", 15, ["anjali_namaste"])]),
]

EVIDENCE_PLAIN = {
    "P1": "Strong: several trials and reviews agree, and a clinical guideline recommends yoga for chronic low back pain.",
    "P2": "Strong for stress and anxiety; moderate for low mood alongside treatment.",
    "P3": "Moderate: trials show better sleep quality, but they are small or short.",
    "P4": "Moderate: trials show modest support for blood pressure and recovery after a heart attack.",
    "P5": "Moderate: reviews suggest small improvements in long-term blood sugar markers alongside medical care.",
    "P6": "Emerging to moderate: small trials and plausible mechanisms.",
    "P7": "Emerging to moderate: small trials and plausible mechanisms.",
    "P8": "Moderate: trials support yoga for joint comfort, mobility and balance.",
    "P9": "Emerging to moderate: benefits are for quality of life, not lung function.",
    "P10": "A foundation course; it supports every other package.",
}

# ---------------------------------------------------------------- free video library (Appendix B)
def V(youtubeId, title, channel, checked, note=None):
    return {"youtubeId": youtubeId, "title": title, "channel": channel, "checked": checked, "note": note}

NR = None  # channel "not recorded"
LIBRARY = [
    # Yoga styles
    ("styles", "hatha", "Hatha basics for beginners", "Hatha", [
        V("v7AYKMP6rOE", "Yoga For Complete Beginners - 20 Minute Home Yoga Workout!", "Yoga With Adriene", True),
        V("pWobp3phsEU", "Yoga For Beginners - The Basics", "Yoga With Adriene", False)]),
    ("styles", "iyengar", "Iyengar (alignment with props)", "Iyengar", [
        V("tb01BlyYeaI", "Iyengar Yoga for Beginners - Class 1", NR, False),
        V("wDYU1CwEpCQ", "Iyengar Yoga for Beginners: 20 minute class for hips, legs and shoulders", NR, False)]),
    ("styles", "viniyoga", "Viniyoga (breath-led therapeutic)", "Viniyoga", [
        V("XG1e74BO7Wk", "20 minute Breath-centered, energizing ViniYoga Practice", NR, False),
        V("Fs55ZYHjp5M", "15 minute Viniyoga for beginners", NR, False)]),
    ("styles", "restorative", "Restorative yoga", "Restorative", [
        V("hG6cUyGWCxA", "30-Minute Restorative Yoga with Props Full Body Self-Care", "Caren Hope (Caren Baginski)", True),
        V("5m_I7EeHNTA", "Restorative Yoga With Props for Full Body + Mind Relaxation", NR, False)]),
    ("styles", "yin", "Yin yoga", "Yin", [
        V("01L4f_oT6DM", "DEEP STRETCH Yin Yoga for Flexibility - 45 min Full Body Yin", "Yoga with Kassandra", True),
        V("l59RmHmQcGc", "45 min Beginner Yin Yoga - Full Body Stretch", "Yoga with Melissa", True)]),
    ("styles", "vinyasa", "Vinyasa flow", "Vinyasa", [
        V("W-e55pc4ZSk", "30 min Full Body Yoga Flow - Intermediate Vinyasa", NR, False),
        V("6zzeSJxJS4s", "30 Min Full Body Flow", NR, False)]),
    ("styles", "ashtanga", "Ashtanga primary series", "Ashtanga", [
        V("WmfV1K8AFJw", "Ashtanga Led Primary Series", "David & Jelena Yoga", True, "75 min, for experienced students"),
        V("SPNjuGqbtUI", "Ashtanga Led Primary Series (counted by Philippa Asher)", NR, False, "For experienced students")]),
    ("styles", "kundalini", "Kundalini kriya", "Kundalini", [
        V("FFAeZDr1veQ", "10 Min Kundalini Kriya For Awakening For Beginners", NR, False, "Avoid breath of fire if pregnant or with high BP"),
        V("LVbvHnTECHA", "30 Min Kundalini Kriya For Beginners", NR, False)]),
    ("styles", "chair", "Chair yoga", None, [
        V("-Ts01MC2mIo", "Chair Yoga", "Yoga With Adriene", False),
        V("kFhG-ZzLNN4", "Yoga For Seniors", "Yoga With Adriene", False)]),
    ("styles", "sun-salutation", "Sun salutation", "Surya Namaskar", [
        V("1xRX1MuoImw", "Step by Step Surya Namaskar for Beginners", NR, False),
        V("Y5eW63PNk80", "Sun Salutation A: Step-by-Step Tutorial", NR, False)]),
    # Breath, meditation and kriyas
    ("breath", "nadi-shodhana", "Alternate nostril breathing", "Nadi Shodhana", [
        V("RH3n55NnJg8", "Alternate Nostril Breathing Technique Tutorial", NR, False),
        V("590IXOY9f0s", "How To Do Alternate Nostril Breathing - Nadi Shodhana", NR, False)]),
    ("breath", "bhramari", "Humming bee breath", "Bhramari", [
        V("KkurfEQrg94", "Learn the Humming Bee Breath Technique - Bhramari Pranayama", NR, False),
        V("mJ2xn-VGp0Y", "How To Do Bhramari Pranayama", NR, False)]),
    ("breath", "kapalbhati", "Skull-shining breath", "Kapalbhati", [
        V("52TOhE94fEg", "How to do Kapalbhati: Step-by-Step Tutorial & Benefits", NR, False, "Not for high BP, heart disease, pregnancy, hernia"),
        V("tLczhOgqf9A", "Learn Kapalbhati Pranayama step by step", NR, False)]),
    ("breath", "sheetali", "Cooling breath", "Sheetali", [
        V("X69POkv2bjo", "Sheetali Pranayama - The Cooling Breath", "Dr. Vasant Lad (as named in title)", False),
        V("eejxedPlaDo", "How to do Sheetali Pranayama or Cooling Breath", NR, False)]),
    ("breath", "yoga-nidra", "Yogic sleep", "Yoga Nidra", [
        V("zLJu3wQA1Ko", "Yoga Nidra - Guided Meditation for Sleep & Relaxation by Gurudev", "Gurudev Sri Sri Ravi Shankar (as named in title)", False),
        V("8XMtzhFNykk", "Guided Yoga Nidra Sleep Meditation", NR, False)]),
    ("breath", "meditation", "Meditation for beginners", "Dhyana", [
        V("d4S4twjeWTs", "Meditation For Inner Peace", "Yoga With Adriene", False),
        V("4pLUleLdwY4", "Meditation for Anxiety", "Yoga With Adriene", False)]),
    ("breath", "mudras", "Hand seals", "Mudras", [
        V("OmS1BCYO_AY", "5 Easy Hand Mudras You Can Use During Meditation", NR, False),
        V("qo0W4NF3p6w", "15 Mudras for Better Physical and Mental Health", NR, False)]),
    ("breath", "bandhas", "Energy locks", "Bandhas", [
        V("uGeIsn5j_wY", "The Bandhas: The Three Locks explained", "Koya Webb (as named in title)", False),
        V("K3DuAK7RY50", "What are the Bandhas?", NR, False)]),
    ("breath", "trataka", "Candle gazing", "Trataka", [
        V("djKG_Yh_Oho", "Trataka Meditation to improve eyesight & build focus", NR, False, "Avoid with epilepsy or glaucoma"),
        V("88hZtbS7FE4", "Trataka Meditation Explained", NR, False)]),
    ("breath", "jala-neti", "Nasal cleansing", "Jala Neti", [
        V("Tmokox2kMDY", "How to use a Neti Pot: Jala Neti Kriya and Nasal Cleansing", NR, False, "Use sterile or boiled, cooled water"),
        V("-2tqQYkmKMA", "How to use a Neti Pot (Jala Neti - the nasal wash)", NR, False)]),
    # Health conditions
    ("conditions", "lower-back", "Lower back pain", "Meru Danda", [
        V("J-05m7bboK0", "Lower Back Love", "Yoga With Adriene", True, "About 6.9 million views"),
        V("XeXz8fIZDCE", "Yoga For Lower Back Pain", "Yoga With Adriene", True)]),
    ("conditions", "neck-shoulder", "Neck and shoulder pain", "Greeva", [
        V("s-7lyvblFNI", "Stretches for Neck, Shoulder & Upper Back Pain Relief", "Mady Morrison", True),
        V("Vlo5yzWM7po", "Yoga For Neck and Shoulder Pain - 20 Minute Beginners Yoga", NR, False)]),
    ("conditions", "stress-anxiety", "Stress and anxiety", "Shanti", [
        V("bJJWArRfKa0", "Yoga for Anxiety - 20 Minute Practice", "Yoga With Adriene", True, "About 4.8 million views"),
        V("hJbRpHZr_d0", "Yoga For Anxiety and Stress", NR, False)]),
    ("conditions", "low-mood", "Low mood (alongside treatment)", "Prasanna", [
        V("Sxddnugwu-8", "Yoga For Depression", "Yoga With Adriene", False)]),
    ("conditions", "sleep", "Sleep", "Nidra", [
        V("v7SN-d4qXx0", "Bedtime Yoga - 20 Minute Bedtime Yoga Practice", "Yoga With Adriene", True),
        V("1r0ypHaSbBU", "Yoga Nidra for Sleep", NR, False)]),
    ("conditions", "high-bp", "High blood pressure", "Hridaya", [
        V("kUVVgiDR1FE", "Yoga for High Blood Pressure", NR, False),
        V("NDp_jRfVA5k", "Yoga for High Blood Pressure, Hypertension", NR, False)]),
    ("conditions", "diabetes", "Type 2 diabetes", "Madhu", [
        V("GMo00u9K2xE", "Yoga for Diabetes", NR, False),
        V("vNzHQnCXwV0", "3 Yoga Poses to Support Organs That Regulate Blood Sugar", NR, False)]),
    ("conditions", "pcos", "PCOS", "Shakti", [
        V("zRWUrWPWD2Y", "Yoga for PCOD/PCOS, Hormonal Imbalances & Irregular Periods", NR, False),
        V("sALH_k6PjSE", "Gentle Yoga for PCOS/PCOD: Support Hormonal Health & Reduce Stress", NR, False)]),
    ("conditions", "digestion", "Digestion and bloating", "Agni", [
        V("WKNHnlpHV4c", "10 min Beginner Yoga for Digestion - Yoga for Gut Health", NR, False),
        V("Ld5IixcG5AI", "Yoga Class for Digestion", NR, False)]),
    ("conditions", "knee-joints", "Knee arthritis and joints", "Sandhi", [
        V("K7pOV1FoThU", "Gentle Yoga for Knee Arthritis: Daily 15-Min Flow", NR, False),
        V("XAlAJfu96VI", "Yin Yoga For Arthritis & Joint Stiffness", NR, False)]),
    ("conditions", "thyroid", "Thyroid support", "Vishuddhi", [
        V("3a-OmR2If1w", "15-Minute Yoga for Thyroid", NR, False, "Keep taking prescribed medication"),
        V("JgOs6jnle0k", "Yoga for Thyroid", NR, False)]),
    ("conditions", "asthma", "Asthma (stable)", "Prana", [
        V("Nn2ypKKZqQs", "Breath & Yoga Practice: Asthma Relief Protocol (15 Minutes)", NR, False, "Keep your inhaler nearby"),
        V("ZC4f4wb4epY", "Yoga for Asthma Relief", NR, False)]),
    ("conditions", "period-pain", "Period pain", "Rajah", [
        V("r6hyWhp5rQg", "Yoga for Period Cramps - 10 min Relief", NR, False),
        V("eZdwBl1yu14", "Yoga for Menstrual Cramps - Gentle Yoga for Your Period", NR, False)]),
    ("conditions", "migraine", "Migraine and headache", "Shiro", [
        V("QFkAl5wHEbg", "Yoga For Migraines", "Yoga With Adriene", False, "Not during an attack"),
        V("moj7zYr-xIA", "Yoga for Headaches & Migraine Relief", NR, False)]),
    ("conditions", "balance-bone", "Balance and bone health (seniors)", "Asthi", [
        V("OM9PJJCFhIU", "Chair Yoga for Osteoporosis - 10 min Exercises for Bone Density and Balance", NR, False),
        V("FE_W6jMsnPY", "Dr. Fishman's 12 Yoga Poses for Bone Health & Osteoporosis of the Spine", "Dr. Loren Fishman (as named in title)", False)]),
]
GROUP_LABEL = {"styles": "Yoga styles", "breath": "Breath, meditation and kriyas", "conditions": "Health conditions"}

# ---------------------------------------------------------------- workspaces (section 3/11, Appendix D)
WORKSPACES = [
    {"slug": "prana-studio", "name": "Prana Studio", "kind": "studio", "brandColor": "#7a3e9d",
     "welcomeText": "Welcome to Prana Studio's home practice space. Your teacher has chosen these programmes for you.",
     "packages": ["P1", "P2", "P3", "P10"], "included": ["P1", "P10"],
     "admin": {"name": "Asha (sample)", "email": "admin@prana.demo"},
     "members": [
         {"name": "Ravi (sample)", "email": "ravi@prana.demo", "progress": [{"episode": "healthy-back-02", "positionSec": 180}], "pathway": ["P1", "P2"]},
         {"name": "Meera (sample)", "email": "meera@prana.demo", "progress": [{"episode": "healthy-back-02", "positionSec": 391, "completed": True}]},
         {"name": "Kabir (sample)", "email": "kabir@prana.demo", "progress": []}]},
    {"slug": "sanjeevani-clinic", "name": "Sanjeevani Clinic", "kind": "clinic", "brandColor": "#1f6f5c",
     "welcomeText": "Sanjeevani Clinic recommends these guided programmes to support your care plan. Practise alongside the advice of your doctor.",
     "packages": ["P1", "P3", "P4", "P5", "P8", "P10"], "included": ["P1", "P10"],
     "admin": {"name": "Dr. Nair (sample)", "email": "admin@sanjeevani.demo"},
     "members": [
         {"name": "Lakshmi (sample)", "email": "lakshmi@sanjeevani.demo", "progress": [{"episode": "healthy-back-02", "positionSec": 95}]},
         {"name": "Arjun (sample)", "email": "arjun@sanjeevani.demo", "progress": []},
         {"name": "Fatima (sample)", "email": "fatima@sanjeevani.demo", "progress": [{"episode": "foundations-01", "positionSec": 0}]}]},
    {"slug": "acme-wellbeing", "name": "Acme Wellbeing", "kind": "corporate", "brandColor": "#2b5ea7",
     "welcomeText": "Acme's wellbeing benefit: short, guided yoga for desk backs, busy minds and better sleep.",
     "packages": ["P1", "P2", "P3", "P7", "P10"], "included": ["P1", "P10"],
     "admin": {"name": "Priya, People Team (sample)", "email": "admin@acme.demo"},
     "members": [
         {"name": "Sam (sample)", "email": "sam@acme.demo", "progress": [{"episode": "healthy-back-02", "positionSec": 250}]},
         {"name": "Neha (sample)", "email": "neha@acme.demo", "progress": []},
         {"name": "Tom (sample)", "email": "tom@acme.demo", "progress": []}]},
]


def main():
    os.makedirs(OUT, exist_ok=True)
    cond_by_pkg = {}
    for c in CONDITIONS:
        cond_by_pkg.setdefault(c["packageId"], []).append(c["id"])
    catalog = {"disclaimer": DISCLAIMER, "currency": "INR", "samplePriceCents": 149900, "bundleDiscountPct": 30, "packages": []}
    total = 0
    for p in PACKAGES:
        eps = []
        for i, (title, minutes, poses) in enumerate(p["episodes"], start=1):
            eps.append({"number": i, "slug": f"{p['slug']}-{i:02d}", "title": title,
                        "plannedMinutes": minutes, "poses": poses, "status": "in_production"})
        total += len(eps)
        catalog["packages"].append({
            "id": p["id"], "slug": p["slug"], "name": p["name"], "sanskrit": p["sanskrit"], "summary": p["summary"],
            "audience": p["audience"], "wave": p["wave"], "priceCents": 0 if p["id"] == "P10" else 149900,
            "isFree": p["id"] == "P10", "evidence": EVIDENCE_PLAIN[p["id"]], "cautions": p["cautions"],
            "conditions": p["conditions"], "episodes": eps})
    assert total == 92, total
    conditions = []
    for c in CONDITIONS:
        conditions.append({k: c.get(k) for k in ["id", "label", "group", "packageId", "forms", "evidence", "evidenceNote",
                                                  "practices", "avoid", "refer", "note", "switchesOn", "library", "sequence"]})
    poses = [{"key": k, "name": v[0], "sanskrit": v[1], "cautions": v[2], "tags": v[3], "imagePath": f"poses/{k}.png"}
             for k, v in POSES.items()]
    library = {"practices": []}
    for group, pid, name, sanskrit, videos in LIBRARY:
        library["practices"].append({"id": pid, "group": group, "groupLabel": GROUP_LABEL[group], "name": name,
                                     "sanskrit": sanskrit, "videos": videos})
    assert len(library["practices"]) == 35
    assert sum(len(p["videos"]) for p in library["practices"]) == 69
    assert len(conditions) == 17 and len(FLAGS) == 19 and len(poses) == 36
    used = {st["poseKey"] for c in CONDITIONS for st in c["sequence"] if st["poseKey"]}
    assert used <= set(POSES), used - set(POSES)
    files = {
        "catalog.json": catalog,
        "conditions.json": conditions,
        "advisor.json": {"flags": FLAGS},
        "poses.json": poses,
        "library.json": library,
        "workspaces.json": WORKSPACES,
    }
    for name, data in files.items():
        with open(os.path.join(OUT, name), "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
        print("wrote seed/" + name)


if __name__ == "__main__":
    main()
