# Действащите лица: 12 различни хора, по един за всяка фигура. Всички са CC0 морфове и кожи.
Y, O = 'young', 'old'
SK = lambda n, f: f'{n}/{f}'
CMO = SK('old_caucasian_male', 'old_lightskinned_male_diffuse.png')
CMM = SK('middleage_caucasian_male', 'middleage_lightskinned_male_diffuse.png')
CMY = SK('young_caucasian_male', 'young_lightskinned_male_diffuse.png')
CMY2 = SK('young_caucasian_male2', 'young_lightskinned_male_diffuse2.png')
CFY = SK('young_caucasian_female', 'young_lightskinned_female_diffuse.png')
CFY2 = SK('young_caucasian_female2', 'young_lightskinned_female_diffuse2.png')
AFY = SK('young_african_female', 'young_darkskinned_female_diffuse.png')
AMM = SK('middleage_african_male', 'middleage_darkskinned_male_diffuse.png')
ASY = SK('young_asian_male', 'young_lightskinned_male_diffuse3.png')

# Коса: (меланин, червеникавост)
GREY, AUBURN, BLOND, BLACK = (0.10, 0.25), (0.62, 0.95), (0.22, 0.62), (0.985, 0.4)
GINGER, BROWN = (0.46, 1.0), (0.78, 0.7)
RED = (1.0, 0.60, 0.40)  # оттенък за рижата коса

SUIT_LOOK = {
    'S': dict(velvet=(0.010, 0.014, 0.050), sheen=(0.30, 0.38, 0.75), gem=(0.05, 0.14, 0.75),
              back=(0.010, 0.014, 0.035), backsheen=(0.16, 0.22, 0.42)),
    'H': dict(velvet=(0.20, 0.004, 0.008), sheen=(0.95, 0.30, 0.25), gem=(0.75, 0.01, 0.03),
              back=(0.075, 0.004, 0.006), backsheen=(0.55, 0.10, 0.08)),
    'D': dict(velvet=(0.33, 0.115, 0.010), sheen=(1.0, 0.72, 0.30), gem=(0.80, 0.02, 0.02),
              back=(0.085, 0.030, 0.008), backsheen=(0.60, 0.33, 0.10)),
    'C': dict(velvet=(0.006, 0.055, 0.024), sheen=(0.30, 0.75, 0.42), gem=(0.01, 0.45, 0.12),
              back=(0.004, 0.026, 0.014), backsheen=(0.10, 0.34, 0.18)),
}

# Жокерът (Руми): шут в две кадифета.
SUIT_LOOK['X'] = dict(velvet=(0.085, 0.006, 0.130), velvet2=(0.42, 0.19, 0.012), sheen=(0.70, 0.35, 0.95), sheen2=(1.0, 0.78, 0.35), gem=(0.75, 0.01, 0.03),
                      back=(0.030, 0.006, 0.045), backsheen=(0.34, 0.12, 0.48))

KING = dict(g='male', ermine=0.085, chain=True)
SMILE = [('expression/units/caucasian/mouth-corner-puller', 0.32), ('expression/units/caucasian/eyebrows-left-up', 0.30), ('expression/units/caucasian/eyebrows-right-up', 0.30)]
QUEEN = dict(g='female', ermine=0.07, det=SMILE)
JACK = dict(g='male', age={Y: 1}, ruff=True, det=[('expression/units/caucasian/mouth-corner-puller', 0.22)])
R, LF = (24, 13, -2, 0), (-24, -13, 2, 0)     # завъртане: тяло, глава, наклон, кимване

CAST = {
    'XX': dict(g='male', age={Y: 0.62, O: 0.38}, eth={'caucasian': 1}, skin=CMY2, eyes='green', browc=(0.05, 0.018, 0.008), brow='eyebrow010', ruff=True, pose=(20, 9, 7, -2),
               det=[(f'expression/units/caucasian/{k}', v) for k, v in (('mouth-corner-puller', 0.95), ('eyebrows-left-up', 0.9), ('eyebrows-left-extern-up', 0.8),
                    ('eyebrows-right-inner-up', 0.3), ('eye-right-slit', 0.25))] + [('nose/nose-point-up', 0.4), ('chin/chin-prominent-incr', 0.5)],
               hair=dict(len=0.07, col=GINGER, tint=RED, wave=0.005, waves=3, clump=0.7, back=0.4)),
    'KS': dict(KING, age={O: 0.85, Y: 0.15}, eth={'caucasian': 1}, skin=CMO, eyes='grey', browc=(0.33, 0.31, 0.29), brow='eyebrow008',
               det=[('nose/nose-hump-incr', 0.4)], pose=R,
               hair=dict(len=0.30, col=GREY, wave=0.005, waves=2.6, clump=0.62, back=0.8, vol=0.016),
               beard=dict(len=0.105, n=34000, wave=0.0022, clump=0.55, col=GREY)),
    'KH': dict(KING, age={O: 0.42, Y: 0.58}, eth={'caucasian': 1}, skin=CMM, eyes='blue', browc=(0.045, 0.016, 0.008), brow='eyebrow006', pose=LF,
               hair=dict(len=0.22, col=AUBURN, wave=0.006, waves=2.4, clump=0.6, back=0.8),
               beard=dict(len=0.055, n=34000, wave=0.002, col=AUBURN)),
    'KD': dict(KING, age={O: 0.30, Y: 0.70}, eth={'caucasian': 1}, skin=CMY2, eyes='green', browc=(0.12, 0.065, 0.022), brow='eyebrow010', pose=R,
               hair=dict(len=0.19, col=BLOND, wave=0.004, waves=2, clump=0.6, back=0.9),
               beard=dict(len=0.030, n=36000, wave=0.001, col=(0.30, 0.75))),
    'KC': dict(KING, age={O: 0.45, Y: 0.55}, eth={'african': 1}, skin=AMM, eyes='brown', browc=(0.006, 0.005, 0.005), brow='eyebrow006', key=2.1, pose=LF,
               hair=dict(len=0.05, col=BLACK, wave=0.0045, waves=5, clump=0.75, back=0.6, vol=0.01),
               beard=dict(len=0.022, n=36000, wave=0.0022, waves=4, clump=0.7, col=BLACK)),
    'QS': dict(QUEEN, age={Y: 1}, eth={'caucasian': 1}, skin=CFY, eyes='ice', browc=(0.010, 0.008, 0.008), brow='eyebrow001', pose=(-24, -14, 3, 0),
               hair=dict(len=0.36, col=BLACK, wave=0.0025, waves=1.6, clump=0.55, back=0.5, n=80000)),
    'QH': dict(QUEEN, age={Y: 1}, eth={'caucasian': 1}, skin=CFY2, eyes='green', browc=(0.16, 0.055, 0.020), brow='eyebrow001', pose=(24, 14, -3, 0),
               hair=dict(len=0.36, col=GINGER, tint=RED, wave=0.009, waves=3.2, clump=0.7, back=0.5, n=80000)),
    'QD': dict(QUEEN, age={Y: 0.93, O: 0.07}, eth={'caucasian': 0.8, 'asian': 0.2}, skin=CFY2, eyes='blue', browc=(0.20, 0.12, 0.055), brow='eyebrow001', pose=(-24, -14, 3, 0),
               hair=dict(len=0.36, col=BLOND, wave=0.007, waves=2.4, clump=0.65, back=0.5, n=80000)),
    'QC': dict(QUEEN, age={Y: 1}, eth={'african': 1}, skin=AFY, eyes='brown', browc=(0.006, 0.005, 0.005), brow='eyebrow001', key=1.6, pose=(24, 14, -3, 0),
               hair=dict(len=0.30, col=BLACK, wave=0.010, waves=6, clump=0.8, back=0.5, vol=0.03, n=80000)),
    'JS': dict(JACK, eth={'caucasian': 1}, skin=CMY, eyes='blue', browc=(0.012, 0.009, 0.008), brow='eyebrow006', pose=R, badge=1, croll=7,
               hair=dict(len=0.15, col=BLACK, wave=0.003, waves=1.6, clump=0.6, back=0.35)),
    'JH': dict(JACK, eth={'caucasian': 1}, skin=CMY2, eyes='green', browc=(0.085, 0.026, 0.010), brow='eyebrow010', pose=LF, badge=-1, croll=-7,
               hair=dict(len=0.16, col=GINGER, tint=RED, wave=0.006, waves=2.6, clump=0.65, back=0.35)),
    'JD': dict(JACK, eth={'caucasian': 0.55, 'african': 0.2, 'asian': 0.25}, skin=CMY, eyes='brownlight', browc=(0.05, 0.026, 0.012), brow='eyebrow006', pose=R, badge=1, croll=7,
               hair=dict(len=0.15, col=BROWN, wave=0.005, waves=2.4, clump=0.6, back=0.35)),
    'JC': dict(JACK, eth={'asian': 1}, skin=ASY, eyes='brown', browc=(0.012, 0.009, 0.008), brow='eyebrow008', pose=LF, badge=-1, croll=-7,
               hair=dict(len=0.15, col=BLACK, wave=0.0015, waves=1.4, clump=0.5, back=0.35)),
}
