"""
Global device catalogue source data (E08-03, E08-04).

Every line:  name | F | P | M | life | pm | cal | esc | class | AP | data
  F    equipment function score 2-10   (Fennigkoh-Smith: 10 life support ... 2 non-patient)
  P    physical risk 1-5               (5 death ... 1 no significant risk)
  M    maintenance requirement 1-5
  life expected life in years
  pm / cal / esc   intervals in MONTHS for planned maintenance, calibration, electrical
                   safety test (0 = not applicable)
  class  electrical protection class I / II / IP (internally powered) / NA (non-electrical)
  AP     applied part B / BF / CF / NA
  data   1 = data-bearing (patient data on device; wipe evidence at disposal, E17-02)

Intervals and scores are INDICATIVE DEFAULTS for a starting maintenance programme.
They follow the published risk-based approach (Fennigkoh & Smith 1989; AAMI EQ56 /
EQ89 risk-based maintenance; WHO "Medical equipment maintenance programme overview",
2011) and common manufacturer practice. Every device type is seeded with status
PROVISIONAL and must be reviewed by a clinical engineering SME (E08-03 acceptance) and
overridden with the OEM manual reference where it differs (E08-06).
"""

SOURCE_REF = ("Indicative default - risk-based maintenance per AAMI EQ56/EQ89 and WHO Medical "
              "Equipment Maintenance Programme Overview (2011); verify against OEM service manual")
SAFETY_STANDARD = "IEC 62353:2014 recurrent test"

CAPABILITIES = [
    # code, name, description, part
    ("CRITICAL_CARE", "Critical care", "Intensive care, high dependency and coronary care units", 1),
    ("THEATRES", "Theatres and anaesthesia", "Operating theatres, anaesthesia and recovery", 1),
    ("EMERGENCY", "Emergency care", "Emergency department, resuscitation and trauma", 1),
    ("IMAGING", "Diagnostic imaging", "Radiology, ultrasound, nuclear medicine and radiotherapy", 1),
    ("MATERNITY", "Maternity and neonatal", "Labour and delivery, obstetrics and neonatal intensive care", 1),
    ("CARDIOLOGY", "Cardiology and vascular", "Cardiac diagnostics, catheter laboratory and vascular", 1),
    ("GENERAL_WARD", "General wards", "Medical and surgical inpatient wards", 1),
    ("LABORATORY", "Laboratory", "Clinical chemistry, haematology, microbiology, blood bank and pathology", 2),
    ("DIALYSIS", "Dialysis and renal", "Haemodialysis, peritoneal dialysis and water treatment", 2),
    ("DENTAL", "Dental", "Dental clinics and maxillofacial", 2),
    ("OPHTHALMOLOGY", "Ophthalmology", "Eye clinics and ophthalmic surgery", 2),
    ("REHABILITATION", "Rehabilitation and physiotherapy", "Physiotherapy, occupational therapy and rehabilitation", 2),
    ("PRIMARY_CARE", "Primary care and outpatients", "General practice, outpatient clinics and ENT", 2),
    ("OCCUPATIONAL_HEALTH", "Occupational health", "Workplace health, screening and fitness assessment", 2),
    ("EMS", "Emergency medical services", "Ambulance, pre-hospital and patient transport", 2),
    ("STERILE_SERVICES", "Sterile services and infection control", "Decontamination, sterilisation and infection control", 2),
]

DEVICES = {
"CRITICAL_CARE": """
Ventilator, intensive care|10|5|5|10|6|12|12|I|BF|1
Ventilator, high-frequency oscillatory|10|5|5|10|6|12|12|I|BF|1
Ventilator, non-invasive (BiPAP/CPAP)|9|4|4|8|12|12|12|II|BF|1
Patient monitor, multiparameter|7|4|3|8|12|12|12|I|CF|1
Central monitoring station|6|3|2|7|12|0|12|I|NA|1
Infusion pump, volumetric|9|4|4|8|12|12|12|I|CF|1
Syringe pump|9|4|4|8|12|12|12|I|CF|1
Patient-controlled analgesia pump|9|4|4|8|12|12|12|I|CF|1
Enteral feeding pump|8|3|3|7|12|0|12|I|BF|0
Defibrillator, monitor/manual|10|5|4|8|6|12|12|I|CF|1
Pacemaker, external temporary|10|5|3|8|12|12|12|IP|CF|0
Haemofiltration system, continuous renal replacement|10|5|5|10|6|12|12|I|CF|1
Intra-aortic balloon pump|10|5|5|10|6|12|12|I|CF|1
Cardiac output monitor|7|3|3|8|12|12|12|I|CF|1
Blood gas analyser, point-of-care|5|3|4|7|6|6|12|I|NA|1
Blood and fluid warmer|8|4|3|8|12|12|12|I|BF|0
Patient warming system, forced air|8|4|3|8|12|12|12|I|BF|0
Hypothermia/hyperthermia unit|8|4|3|10|12|12|12|I|BF|0
Suction unit, electric|8|4|3|10|12|0|12|I|NA|0
Suction regulator, wall vacuum|7|3|2|10|12|0|0|NA|NA|0
Oxygen flowmeter|7|3|2|10|12|0|0|NA|NA|0
Medical air/oxygen blender|8|4|2|10|12|12|0|NA|NA|0
Capnograph|7|3|3|8|12|12|12|I|BF|0
Pulse oximeter, bedside|6|3|2|7|12|12|12|I|BF|0
Bed, intensive care electric|7|4|3|10|12|0|12|I|NA|0
Pressure-relieving mattress system, active|6|3|3|7|12|0|12|I|NA|0
Bronchoscope, flexible|7|3|4|7|12|0|12|NA|BF|0
Video laryngoscope|7|3|2|7|12|0|12|IP|BF|0
Ultrasound scanner, point-of-care|6|3|2|7|12|0|12|I|BF|1
Electroencephalography monitor, continuous|6|3|3|8|12|12|12|I|BF|1
Intracranial pressure monitor|7|4|3|8|12|12|12|I|CF|0
Humidifier, heated respiratory|8|3|3|8|12|0|12|I|NA|0
Bilirubin meter, transcutaneous|5|2|2|7|12|12|0|IP|BF|0
Patient lift, ceiling/mobile hoist|6|4|3|10|6|0|12|I|NA|0
""",
"THEATRES": """
Anaesthesia workstation|10|5|5|12|6|12|12|I|BF|1
Anaesthetic gas monitor|7|4|3|8|12|12|12|I|BF|0
Vaporiser, anaesthetic agent|9|5|3|10|12|12|0|NA|NA|0
Electrosurgical unit|9|5|4|10|6|12|12|I|CF|0
Electrosurgical smoke evacuator|5|2|2|8|12|0|12|I|NA|0
Vessel sealing generator|9|4|4|10|6|12|12|I|CF|0
Ultrasonic surgical aspirator|9|4|4|10|6|12|12|I|BF|0
Ultrasonic scalpel generator|9|4|4|10|6|12|12|I|BF|0
Operating table, electro-hydraulic|7|4|4|15|12|0|12|I|NA|0
Operating light, surgical|6|3|2|15|12|0|12|I|NA|0
Surgical microscope|6|3|3|12|12|0|12|I|NA|0
Laparoscopic video tower|7|3|3|8|12|0|12|I|BF|1
Insufflator, laparoscopic|8|4|3|8|12|12|12|I|BF|0
Light source, endoscopic|6|3|2|8|12|0|12|I|NA|0
Arthroscopy pump|8|4|3|8|12|12|12|I|BF|0
Surgical laser, CO2|9|5|4|10|6|12|12|I|NA|0
Surgical laser, Nd:YAG/Holmium|9|5|4|10|6|12|12|I|NA|0
Surgical navigation system|7|4|4|8|12|12|12|I|BF|1
Surgical robot system|9|5|5|10|6|12|12|I|BF|1
Tourniquet, pneumatic|8|4|3|10|12|12|12|I|NA|0
Power tool system, surgical|8|4|3|8|12|0|12|I|B|0
Dermatome, powered|8|4|3|8|12|0|12|I|B|0
Cell saver, autotransfusion|9|5|4|10|6|12|12|I|CF|0
Heart-lung machine|10|5|5|10|6|12|12|I|CF|1
Heater-cooler unit|8|4|4|10|6|12|12|I|NA|0
Activated clotting time analyser|5|3|3|8|12|6|12|I|NA|0
C-arm, mobile fluoroscopy|6|4|4|10|6|12|12|I|B|1
Neuromuscular transmission monitor|6|3|2|8|12|12|12|IP|BF|0
Bispectral index monitor|6|3|2|8|12|12|12|I|BF|0
Nerve stimulator, peripheral|6|3|2|8|12|12|12|IP|BF|0
Warming cabinet, blanket and fluid|4|2|2|12|12|12|12|I|NA|0
Patient transfer system, theatre|5|3|2|10|12|0|0|NA|NA|0
Recovery trolley, electric|5|3|2|10|12|0|12|I|NA|0
Cryosurgical unit|8|4|3|10|12|12|12|I|BF|0
""",
"EMERGENCY": """
Defibrillator, automated external|10|5|3|8|12|0|12|IP|BF|0
Mechanical CPR device|10|5|4|8|6|0|12|IP|NA|0
Transport ventilator|10|5|4|8|6|12|12|IP|BF|0
Transport monitor|7|4|3|8|12|12|12|IP|CF|0
Resuscitation trolley, equipped|8|4|2|10|12|0|0|NA|NA|0
Manual resuscitator, reusable|9|5|2|5|12|0|0|NA|NA|0
Rapid infuser|9|5|4|8|6|12|12|I|CF|0
Trauma stretcher, hydraulic|5|3|2|10|12|0|0|NA|NA|0
Electrocardiograph, 12-lead|6|3|2|8|12|12|12|I|CF|1
Spot vital signs monitor|6|3|2|7|12|12|12|IP|BF|0
Thermometer, tympanic/infrared|4|2|1|5|12|12|0|IP|NA|0
Glucometer, point-of-care|5|3|2|5|12|6|0|IP|NA|0
Cardiac marker analyser, point-of-care|5|3|3|7|12|6|12|I|NA|1
Otoscope/ophthalmoscope set, wall|3|2|1|10|24|0|24|II|NA|0
Splint, vacuum mattress|5|3|1|8|12|0|0|NA|NA|0
Traction splint|5|3|1|8|12|0|0|NA|NA|0
Plaster saw, oscillating|4|3|2|10|12|0|12|II|NA|0
Nebuliser, compressor|7|2|2|5|12|0|12|II|NA|0
Oxygen concentrator|8|3|3|7|12|12|12|II|NA|0
Bladder scanner|5|2|2|7|12|12|12|IP|BF|0
Examination light, mobile|3|2|1|10|24|0|24|I|NA|0
Patient trolley, emergency|5|3|2|10|12|0|0|NA|NA|0
Video laryngoscope, emergency|7|3|2|7|12|0|12|IP|BF|0
Haemoglobin analyser, point-of-care|5|3|2|7|12|6|0|IP|NA|0
Doppler, handheld vascular|5|2|1|7|12|0|12|IP|BF|0
Blood pressure monitor, automated|6|3|2|7|12|12|12|I|BF|0
Infusion pump, emergency volumetric|9|4|4|8|12|12|12|I|CF|0
Decontamination shower unit|4|2|2|15|12|0|12|I|NA|0
""",
"IMAGING": """
Radiographic system, fixed digital|6|4|4|12|6|12|12|I|B|1
Radiographic unit, mobile digital|6|4|4|10|6|12|12|I|B|1
Fluoroscopy system, remote-controlled|6|4|5|12|6|12|12|I|B|1
Angiography system, interventional|7|5|5|10|6|12|12|I|B|1
Computed tomography scanner|6|4|5|10|3|12|12|I|B|1
Magnetic resonance imaging system|6|4|5|12|3|12|12|I|BF|1
MRI-conditional patient monitor|7|4|3|8|12|12|12|I|CF|1
MRI contrast injector|7|4|3|8|12|12|12|I|CF|0
CT contrast injector|7|4|3|8|12|12|12|I|CF|0
Mammography system, digital|6|4|4|10|6|6|12|I|B|1
Bone densitometer, DEXA|6|3|3|10|12|12|12|I|B|1
Ultrasound scanner, general imaging|6|3|3|8|12|0|12|I|BF|1
Ultrasound scanner, cardiac (echo)|6|3|3|8|12|0|12|I|CF|1
Gamma camera/SPECT|6|4|5|12|6|6|12|I|B|1
PET-CT scanner|6|4|5|10|3|6|12|I|B|1
Dose calibrator, radionuclide|5|3|3|12|12|12|12|I|NA|0
Linear accelerator, radiotherapy|10|5|5|12|3|1|12|I|B|1
Brachytherapy afterloader|10|5|5|12|3|3|12|I|B|1
Radiotherapy treatment planning system|5|4|3|7|12|0|0|I|NA|1
Dental panoramic radiography unit|6|3|3|10|12|12|12|I|B|1
Dental intraoral X-ray unit|6|3|2|10|12|12|12|I|B|0
Picture archiving and communication system workstation|3|2|2|5|12|0|12|I|NA|1
Diagnostic display, medical grade|3|2|1|6|12|12|0|I|NA|0
Image printer, dry film|2|1|2|7|12|0|12|I|NA|1
Computed radiography reader|5|3|3|8|12|12|12|I|NA|1
Lead apron set|4|3|1|10|12|0|0|NA|NA|0
Radiation survey meter|5|3|2|10|12|12|0|IP|NA|0
Personal dosimeter reader|4|2|2|10|12|12|12|I|NA|1
Ultrasound scanner, portable|6|3|2|7|12|0|12|IP|BF|1
Lithotripter, extracorporeal shock wave|9|4|4|10|6|12|12|I|BF|1
""",
"MATERNITY": """
Infant incubator|10|5|4|10|6|12|12|I|BF|0
Transport incubator|10|5|4|10|6|12|12|IP|BF|0
Infant radiant warmer|10|5|3|10|6|12|12|I|BF|0
Neonatal ventilator|10|5|5|10|6|12|12|I|BF|1
Neonatal CPAP system|9|5|4|8|6|12|12|I|BF|0
Phototherapy unit|8|3|3|8|12|12|12|I|NA|0
Phototherapy blanket, fibreoptic|8|3|2|7|12|12|12|I|BF|0
Fetal monitor, cardiotocograph|6|4|3|8|12|12|12|I|BF|1
Fetal Doppler, handheld|5|2|1|7|12|0|12|IP|BF|0
Delivery bed, electric|6|3|3|12|12|0|12|I|NA|0
Infant resuscitaire|10|5|3|10|6|12|12|I|BF|0
Neonatal monitor, multiparameter|7|4|3|8|12|12|12|I|CF|1
Neonatal pulse oximeter|6|3|2|7|12|12|12|I|BF|0
Breast pump, hospital grade|4|2|2|7|12|12|12|II|NA|0
Infant scale, electronic|4|2|1|10|12|12|0|IP|NA|0
Vacuum extractor, obstetric|8|4|2|10|12|12|12|I|NA|0
Neonatal syringe pump|9|4|4|8|12|12|12|I|CF|0
Cerebral function monitor, neonatal|6|3|3|8|12|12|12|I|BF|1
Blood gas analyser, neonatal|5|3|4|7|6|6|12|I|NA|1
Cord blood gas analyser|5|3|3|7|6|6|12|I|NA|0
Neonatal hearing screener|5|2|2|7|12|12|0|IP|BF|1
Milk warmer|3|2|1|7|12|12|12|I|NA|0
Neonatal transcutaneous monitor|6|3|3|8|12|12|12|I|BF|0
Colposcope|5|2|2|10|12|0|12|I|NA|0
""",
"CARDIOLOGY": """
Cardiac catheterisation recording system|7|4|4|10|6|12|12|I|CF|1
Electrophysiology recording system|7|4|4|10|6|12|12|I|CF|1
Cardiac ablation generator|9|5|4|10|6|12|12|I|CF|0
Cardiac stimulator, programmable|9|5|3|10|12|12|12|I|CF|0
Holter recorder|5|2|1|5|12|0|0|IP|CF|1
Holter analysis system|5|3|2|7|12|0|12|I|NA|1
Ambulatory blood pressure monitor|5|2|1|5|12|12|0|IP|BF|1
Exercise stress test system|7|4|3|10|12|12|12|I|CF|1
Treadmill, cardiac stress|6|4|3|10|12|0|12|I|NA|0
Pacemaker programmer|7|4|2|8|12|0|12|I|CF|1
Intravascular ultrasound system|6|4|3|8|12|0|12|I|CF|1
Fractional flow reserve system|6|4|3|8|12|12|12|I|CF|1
Vascular Doppler system|5|2|2|8|12|0|12|I|BF|1
Tilt table, cardiology|5|3|3|12|12|0|12|I|NA|0
ECG management system|3|3|2|7|12|0|0|I|NA|1
Implantable device remote monitor base|5|3|1|5|24|0|0|II|NA|1
""",
"GENERAL_WARD": """
Hospital bed, electric|5|3|3|10|12|0|12|I|NA|0
Bariatric bed, electric|5|4|3|10|12|0|12|I|NA|0
Infusion pump, general ward|9|4|4|8|12|12|12|I|CF|0
Vital signs monitor, ward|6|3|2|7|12|12|12|IP|BF|0
Blood pressure monitor, manual aneroid|4|2|1|7|12|12|0|NA|NA|0
Thermometer, electronic|4|2|1|5|12|12|0|IP|NA|0
Patient scale, chair/standing|4|2|1|10|12|12|0|IP|NA|0
Commode, shower chair|2|2|1|8|12|0|0|NA|NA|0
Medication refrigerator|4|3|2|10|12|12|12|I|NA|0
Blood bank refrigerator, ward satellite|5|4|3|10|6|12|12|I|NA|0
Medication dispensing cabinet, automated|3|3|3|8|12|0|12|I|NA|1
Nurse call system|5|3|2|12|12|0|12|I|NA|0
Pressure-relieving mattress, alternating|6|3|3|7|12|0|12|I|NA|0
Sequential compression device|7|3|2|7|12|12|12|I|BF|0
Wheelchair, manual|3|2|2|8|12|0|0|NA|NA|0
Wheelchair, powered|4|3|3|8|12|0|12|IP|NA|0
Stretcher, patient transport|5|3|2|10|12|0|0|NA|NA|0
Electrocardiograph, ward|6|3|2|8|12|12|12|I|CF|1
Wound therapy unit, negative pressure|8|3|3|7|12|12|12|II|BF|0
Bed exit alarm system|4|2|1|7|12|0|12|IP|NA|0
""",
"LABORATORY": """
Clinical chemistry analyser|5|3|5|8|3|1|12|I|NA|1
Immunoassay analyser|5|3|5|8|3|1|12|I|NA|1
Haematology analyser|5|3|5|8|3|1|12|I|NA|1
Coagulation analyser|5|3|4|8|6|1|12|I|NA|1
Urine analyser|5|3|3|8|6|1|12|I|NA|1
Blood gas analyser, laboratory|5|3|4|7|6|6|12|I|NA|1
Electrolyte analyser|5|3|4|7|6|6|12|I|NA|1
HbA1c analyser|5|3|3|8|6|6|12|I|NA|1
Erythrocyte sedimentation rate analyser|4|2|2|8|12|12|12|I|NA|0
Microbiology culture system, automated|5|3|4|10|6|12|12|I|NA|1
Microbial identification system|5|3|4|10|6|12|12|I|NA|1
Molecular PCR analyser|5|3|4|8|6|12|12|I|NA|1
Nucleic acid extractor|4|2|3|8|6|12|12|I|NA|0
Flow cytometer|5|3|4|10|6|12|12|I|NA|1
Centrifuge, benchtop|4|3|3|10|12|12|12|I|NA|0
Centrifuge, refrigerated|4|3|3|10|12|12|12|I|NA|0
Microcentrifuge|4|2|2|8|12|12|12|I|NA|0
Cytocentrifuge|4|2|3|10|12|12|12|I|NA|0
Biological safety cabinet, class II|4|4|3|15|12|12|12|I|NA|0
Fume hood, laboratory|4|4|2|20|12|12|12|I|NA|0
Laminar flow cabinet|4|3|2|15|12|12|12|I|NA|0
Incubator, laboratory CO2|4|2|3|10|12|12|12|I|NA|0
Incubator, laboratory general|4|2|2|10|12|12|12|I|NA|0
Water bath, laboratory|4|2|2|10|12|12|12|I|NA|0
Dry block heater|4|2|1|10|12|12|12|I|NA|0
Refrigerator, laboratory|4|3|2|10|12|12|12|I|NA|0
Freezer, ultra-low temperature|4|3|3|10|12|12|12|I|NA|0
Blood bank refrigerator|5|4|3|10|6|6|12|I|NA|0
Plasma freezer|5|4|3|10|6|6|12|I|NA|0
Platelet agitator incubator|5|4|3|10|6|6|12|I|NA|0
Blood grouping analyser|5|4|4|8|6|1|12|I|NA|1
Plasma thawer|5|3|2|10|12|12|12|I|NA|0
Microscope, binocular|4|2|2|15|12|0|12|I|NA|0
Microscope, fluorescence|4|2|3|12|12|0|12|I|NA|0
Microscope, digital slide scanner|4|3|3|8|12|12|12|I|NA|1
Tissue processor|4|3|3|10|6|12|12|I|NA|0
Embedding centre|4|2|2|10|12|12|12|I|NA|0
Microtome, rotary|4|3|2|15|12|0|12|I|NA|0
Cryostat|4|3|3|10|12|12|12|I|NA|0
Slide stainer, automated|4|2|3|10|6|0|12|I|NA|0
Pipette, single-channel adjustable|4|2|1|5|6|6|0|NA|NA|0
Pipette, multichannel|4|2|1|5|6|6|0|NA|NA|0
Analytical balance|4|2|2|10|12|6|12|I|NA|0
pH meter|4|2|1|7|12|3|12|I|NA|0
Spectrophotometer|4|2|2|10|12|6|12|I|NA|0
Microplate reader|4|2|2|8|12|6|12|I|NA|1
Microplate washer|4|2|2|8|12|0|12|I|NA|0
Autoclave, laboratory|4|4|3|15|6|12|12|I|NA|0
Water purification system, laboratory|4|3|3|10|6|6|12|I|NA|0
Laboratory thermometer, reference|4|2|1|10|12|12|0|NA|NA|0
Temperature data logger|3|2|1|5|12|12|0|IP|NA|0
Shaker/rotator, laboratory|3|1|1|10|12|0|12|I|NA|0
Vortex mixer|3|1|1|8|12|0|12|I|NA|0
Hot plate stirrer|3|2|1|10|12|0|12|I|NA|0
Sample transport pneumatic tube station|3|2|3|15|12|0|12|I|NA|0
""",
"DIALYSIS": """
Haemodialysis machine|10|5|5|10|6|12|12|I|CF|1
Haemodiafiltration machine|10|5|5|10|6|12|12|I|CF|1
Peritoneal dialysis cycler|9|4|3|7|12|12|12|I|BF|1
Reverse osmosis water treatment plant|8|5|5|15|3|6|12|I|NA|0
Portable reverse osmosis unit|8|5|4|10|6|6|12|I|NA|0
Dialyser reprocessing system|7|4|4|10|6|12|12|I|NA|0
Dialysis chair, electric|5|3|2|10|12|0|12|I|NA|0
Conductivity meter, dialysis|5|4|1|8|12|6|0|IP|NA|0
Bicarbonate mixing system|6|4|3|12|6|12|12|I|NA|0
Plasmapheresis system|10|5|4|10|6|12|12|I|CF|1
Blood volume monitor|6|3|2|8|12|12|12|I|NA|0
Dialysis water endotoxin analyser|5|3|2|8|12|12|12|I|NA|0
Patient weighing scale, dialysis|4|3|1|10|12|6|0|I|NA|0
Vascular access ultrasound|6|3|2|7|12|0|12|IP|BF|1
""",
"DENTAL": """
Dental chair unit|6|3|3|12|12|0|12|I|B|0
Dental handpiece, high-speed|5|3|3|5|6|0|0|NA|B|0
Dental handpiece, low-speed|5|3|3|5|6|0|0|NA|B|0
Dental micromotor|5|3|2|7|12|0|12|I|B|0
Ultrasonic scaler|5|3|2|7|12|0|12|I|B|0
Dental curing light|4|2|1|5|12|12|12|IP|NA|0
Apex locator|5|2|1|7|12|12|0|IP|BF|0
Endodontic motor|5|3|2|7|12|12|12|IP|B|0
Dental compressor, oil-free|4|2|3|10|6|0|12|I|NA|0
Dental suction unit|4|2|3|10|6|0|12|I|NA|0
Dental amalgamator|3|2|1|8|12|0|12|I|NA|0
Dental intraoral scanner|4|2|2|6|12|12|12|I|B|1
Dental milling unit, CAD/CAM|3|2|3|8|12|12|12|I|NA|1
Dental cone-beam CT|6|4|4|10|12|12|12|I|B|1
Dental electrosurgery unit|8|4|2|8|12|12|12|I|BF|0
Dental implant motor|6|3|2|7|12|12|12|I|B|0
Dental laser|7|4|3|8|12|12|12|I|NA|0
Dental steriliser, class B|4|4|3|10|6|12|12|I|NA|0
Dental ultrasonic cleaner|3|2|1|8|12|0|12|I|NA|0
Phosphor plate scanner, dental|4|2|2|8|12|12|12|I|NA|1
""",
"OPHTHALMOLOGY": """
Slit lamp biomicroscope|5|2|2|12|12|0|12|I|NA|0
Phacoemulsification system|9|4|4|10|6|12|12|I|BF|0
Vitrectomy system|9|5|4|10|6|12|12|I|BF|0
Ophthalmic laser, photocoagulator|8|4|3|10|12|12|12|I|NA|0
Ophthalmic laser, YAG|8|4|3|10|12|12|12|I|NA|0
Excimer laser, refractive|8|4|5|10|6|3|12|I|NA|1
Femtosecond laser, ophthalmic|8|4|5|10|6|3|12|I|NA|1
Optical coherence tomography|5|2|2|8|12|12|12|I|NA|1
Fundus camera|5|2|2|8|12|0|12|I|NA|1
Visual field analyser|5|2|2|10|12|12|12|I|NA|1
Autorefractor/keratometer|4|2|2|8|12|12|12|I|NA|1
Tonometer, non-contact|5|2|2|8|12|12|12|I|NA|0
Tonometer, applanation|5|2|1|10|12|6|0|NA|NA|0
Optical biometer|5|3|2|8|12|12|12|I|NA|1
Corneal topographer|4|2|2|8|12|12|12|I|NA|1
Ophthalmic ultrasound (A/B scan)|5|2|2|8|12|12|12|I|BF|1
Operating microscope, ophthalmic|6|3|3|12|12|0|12|I|NA|0
Indirect ophthalmoscope|4|2|1|10|12|0|12|IP|NA|0
Lensmeter, automated|3|2|1|10|12|12|12|I|NA|0
Specular microscope|4|2|2|8|12|12|12|I|NA|1
""",
"REHABILITATION": """
Ultrasound therapy unit|8|3|2|8|12|12|12|I|BF|0
Electrotherapy stimulator (TENS/NMES)|8|3|2|7|12|12|12|I|BF|0
Interferential therapy unit|8|3|2|8|12|12|12|I|BF|0
Shortwave diathermy unit|8|4|3|10|12|12|12|I|BF|0
Laser therapy unit, low-level|8|3|2|8|12|12|12|I|NA|0
Shockwave therapy unit, radial|8|3|3|8|12|12|12|I|NA|0
Traction unit, cervical/lumbar|8|3|2|10|12|12|12|I|NA|0
Continuous passive motion device|8|3|2|8|12|0|12|I|NA|0
Treadmill, rehabilitation|6|3|3|10|12|0|12|I|NA|0
Exercise cycle, rehabilitation|6|2|2|10|12|0|12|I|NA|0
Parallel bars|4|3|1|15|12|0|0|NA|NA|0
Tilt table, rehabilitation|6|3|3|12|12|0|12|I|NA|0
Isokinetic dynamometer|6|3|3|10|12|12|12|I|NA|1
Hydrotherapy pool plant|6|4|4|15|6|6|12|I|NA|0
Hot pack heater (hydrocollator)|5|3|2|10|12|12|12|I|NA|0
Paraffin wax bath|5|3|1|8|12|12|12|I|NA|0
Cryotherapy unit|6|3|2|8|12|12|12|I|NA|0
Gait trainer, robotic|8|4|4|10|6|12|12|I|NA|1
Patient hoist, rehabilitation|6|4|3|10|6|0|12|I|NA|0
Standing frame, powered|5|3|2|10|12|0|12|I|NA|0
Pressure mapping system|4|2|2|7|12|12|12|IP|NA|1
""",
"PRIMARY_CARE": """
Examination couch, electric|4|2|2|12|12|0|12|I|NA|0
Examination couch, manual|3|2|1|15|24|0|0|NA|NA|0
Diagnostic set, wall-mounted|4|2|1|10|24|0|24|II|NA|0
Electrocardiograph, resting|6|3|2|8|12|12|12|I|CF|1
Spirometer|5|2|2|7|12|1|12|IP|BF|1
Audiometer, diagnostic|5|2|2|10|12|12|12|I|NA|1
Tympanometer|5|2|2|10|12|12|12|I|NA|0
ENT treatment unit|5|3|3|10|12|0|12|I|NA|0
Nasopharyngoscope, flexible|6|3|3|7|12|0|12|NA|BF|0
Blood pressure monitor, clinic automated|6|3|2|7|12|12|12|I|BF|0
Vaccine refrigerator|5|4|3|10|6|12|12|I|NA|0
Cold chain temperature monitor|4|3|1|5|12|12|0|IP|NA|0
Minor surgery electrocautery unit|8|4|2|8|12|12|12|I|BF|0
Cryotherapy unit, dermatology|7|3|2|8|12|0|0|NA|NA|0
Dermatoscope, digital|4|2|1|7|24|0|0|IP|NA|1
Doppler, ankle-brachial index|5|2|1|7|12|12|12|IP|BF|0
Point-of-care analyser, multi-test|5|3|2|7|12|6|12|I|NA|1
Height measure, stadiometer|3|1|1|10|24|24|0|NA|NA|0
Weighing scale, adult clinical|4|2|1|10|12|12|0|IP|NA|0
Peak flow meter, reusable|4|2|1|3|12|0|0|NA|NA|0
Steriliser, benchtop clinic|4|4|3|10|6|12|12|I|NA|0
Ultrasound scanner, clinic|6|3|2|7|12|0|12|I|BF|1
Ear irrigator, electronic|4|2|1|7|12|0|12|I|NA|0
Colposcope, clinic|5|2|2|10|12|0|12|I|NA|0
Defibrillator, clinic AED|10|5|3|8|12|0|12|IP|BF|0
""",
"OCCUPATIONAL_HEALTH": """
Audiometer, screening|5|2|2|10|12|12|12|IP|NA|1
Audiometric booth|3|1|2|20|12|12|0|NA|NA|0
Vision screener|4|2|1|10|12|12|12|I|NA|0
Spirometer, occupational screening|5|2|2|7|12|1|12|IP|BF|1
Breath alcohol analyser, evidential|5|3|2|8|6|6|12|I|NA|1
Breath alcohol screener, handheld|4|3|1|5|6|6|0|IP|NA|1
Drug testing analyser, point-of-care|4|3|2|7|12|12|12|I|NA|1
Body composition analyser|4|2|1|8|12|12|12|I|BF|1
Hand grip dynamometer|3|1|1|10|12|12|0|NA|NA|0
Exercise ECG system, fitness assessment|7|4|3|10|12|12|12|I|CF|1
Treadmill, fitness assessment|6|4|3|10|12|0|12|I|NA|0
Vibration exposure meter|3|1|1|8|12|12|0|IP|NA|0
Sound level meter|3|1|1|10|12|12|0|IP|NA|0
Personal noise dosimeter|3|1|1|8|12|12|0|IP|NA|0
Gas detector, multi-gas|4|3|2|5|6|6|0|IP|NA|0
Eyewash station, plumbed|4|3|1|15|12|0|0|NA|NA|0
Emergency shower|4|3|1|15|12|0|0|NA|NA|0
Pulse oximeter, fingertip|6|3|1|5|12|12|0|IP|BF|0
Ishihara/colour vision test set|3|1|1|10|24|0|0|NA|NA|0
Medical examination couch, occupational|3|2|1|15|24|0|0|NA|NA|0
""",
"EMS": """
Defibrillator/monitor, pre-hospital|10|5|4|8|6|12|12|IP|CF|1
Ambulance stretcher, powered|6|4|3|10|6|0|12|IP|NA|0
Ambulance stretcher loading system|6|4|3|10|6|0|12|I|NA|0
Stair chair, evacuation|5|4|2|10|6|0|0|NA|NA|0
Scoop stretcher|5|3|1|10|12|0|0|NA|NA|0
Spinal board|5|3|1|10|12|0|0|NA|NA|0
Portable suction unit, battery|8|4|3|8|6|0|12|IP|NA|0
Oxygen regulator, portable cylinder|8|4|2|10|12|12|0|NA|NA|0
Emergency transport ventilator, compact|10|5|4|8|6|12|12|IP|BF|0
Infusion pump, transport|9|4|4|8|12|12|12|IP|CF|0
Syringe driver, ambulatory|9|4|3|7|12|12|12|IP|CF|0
Capnometer, handheld|6|3|2|7|12|12|0|IP|BF|0
Vital signs monitor, pre-hospital|7|4|3|8|12|12|12|IP|CF|1
Glucometer, pre-hospital|5|3|1|5|12|6|0|IP|NA|0
Patient warming blanket, battery|7|3|2|7|12|12|12|IP|BF|0
Vacuum mattress, immobilisation|5|3|1|8|12|0|0|NA|NA|0
Incubator transport system, ambulance|10|5|4|10|6|12|12|IP|BF|0
Ambulance medical gas pipeline|7|4|2|12|12|0|0|NA|NA|0
Telemetry ECG transmitter|6|3|2|7|12|0|0|IP|CF|1
Mechanical CPR device, pre-hospital|10|5|4|8|6|0|12|IP|NA|0
""",
"STERILE_SERVICES": """
Steam steriliser, large chamber|5|5|5|15|3|12|12|I|NA|0
Steam steriliser, benchtop|4|4|3|10|6|12|12|I|NA|0
Low-temperature plasma steriliser|5|5|4|10|6|12|12|I|NA|0
Ethylene oxide steriliser|5|5|5|15|3|12|12|I|NA|0
Washer-disinfector, instrument|4|4|4|12|6|12|12|I|NA|0
Washer-disinfector, endoscope|5|4|4|10|6|12|12|I|NA|0
Endoscope drying cabinet|4|3|2|10|12|12|12|I|NA|0
Ultrasonic cleaner, instrument|3|2|2|10|12|12|12|I|NA|0
Heat sealer, pouch|3|2|1|8|12|12|12|I|NA|0
Bedpan washer-disinfector|3|3|3|10|6|12|12|I|NA|0
Drying cabinet, instrument|3|2|1|10|12|12|12|I|NA|0
Biological indicator incubator|4|3|1|8|12|12|12|I|NA|0
Instrument tracking scanner station|2|1|1|5|24|0|12|I|NA|1
UV disinfection unit, room|4|3|2|8|12|12|12|I|NA|0
Hydrogen peroxide room decontamination unit|4|3|3|8|12|12|12|I|NA|0
Air purifier, HEPA mobile|4|2|2|8|12|12|12|I|NA|0
""",
}


def parse():
    out = []
    for cap, block in DEVICES.items():
        for line in block.strip().splitlines():
            name, f, p, m, life, pm, cal, esc, ec, ap, db = [x.strip() for x in line.split("|")]
            out.append(dict(capability=cap, name=name, f=int(f), p=int(p), m=int(m), life=int(life),
                            pm=int(pm), cal=int(cal), esc=int(esc), ec=ec, ap=ap, data=db == "1"))
    return out


if __name__ == "__main__":
    d = parse()
    part1 = {c[0] for c in CAPABILITIES if c[3] == 1}
    print("device types:", len(d), "part1:", sum(1 for x in d if x["capability"] in part1),
          "part2:", sum(1 for x in d if x["capability"] not in part1), "capabilities:", len(CAPABILITIES))
    names = [x["name"] for x in d]
    dup = {n for n in names if names.count(n) > 1}
    print("duplicates:", dup)
