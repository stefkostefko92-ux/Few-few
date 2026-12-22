// English — the two information pages: the company (About us) and the glossary. Facts from the catalogue
// (pp. 07, 09, 11, 12, 66), the installation videos and ../../products.mjs; pit and headroom are the two general
// terms the catalogue does not explain.

export default {
  infoSlugs: {
    about: 'about.html',
    glossary: 'lift-glossary.html',
  },
  infoMeta: {
    about: {
      title: 'About us: lift bracket manufacturer in Italy | Panev',
      description: 'Panev Ascensori SAS designs and makes patented brackets for lifts and goods lifts in Italy: registered office in Vittuone, production in Cornaredo (Milan). B2B.',
      keywords: ['Panev Ascensori', 'lift bracket manufacturer', 'elevator components manufacturer Italy', 'lift components supplier Italy', 'lift brackets made in Italy', 'Milan lift components', 'Carbon Stealth'],
    },
    glossary: {
      title: 'Lift & elevator glossary: shaft, sill, counterweight | Panev',
      description: 'What are the lift shaft, pit, headroom, landing door, sill, counterweight and its guide rails? 20 lift and elevator terms explained in plain words.',
      keywords: ['elevator terminology', 'lift shaft terminology', 'lift glossary', 'elevator pit', 'landing door sill', 'elevator counterweight', 'elevator door terminology', 'Panev Ascensori', 'Carbon Stealth'],
    },
  },
  info: {
    about: {
      crumb: 'About us',
      kicker: 'Company · Vittuone and Cornaredo (Milan)',
      h1: 'Panev Ascensori, Italian manufacturer of lift brackets',
      lead: 'Panev Ascensori SAS designs and makes brackets in Italy for fixing the components of lifts and goods lifts: landing doors and counterweight guide rails. The registered office is in Vittuone and production is in Cornaredo, in the province of Milan.',
      photosTitle: 'From the press brake to the shaft',
      photosLead: 'Production in Cornaredo and the brackets fitted on building sites: real photos.',
      factsTitle: 'How we work',
      facts: [
        ['Design and production', 'Entirely in Italy. The brackets are cut, perforated and bent from 4 and 5 mm sheet steel to UNI EN 10025, with a galvanised finish.'],
        ['A system made for installers', 'Perforated, hinged and slotted: it is adjusted on site to uneven or out-of-square walls, in DX and SX versions.'],
        ['Patented solution', 'The adjustable fixing with an articulated joint is protected in Italy by utility model patent No. 202023000002112 (UIBM).'],
        ['Public prices', 'The price list is online, excl. VAT. We sell only to professional operators with a VAT number, and orders are placed by email.'],
        ['Delivery and warranty', 'Standard delivery in about 2 – 3 working weeks, express in 1 week on request. 2-year warranty on manufacturing defects.'],
      ],
      familiesTitle: 'What we make',
      dataTitle: 'Company details',
      map: 'Open in map',
      contactsCta: 'Contacts & orders',
    },
    glossary: {
      crumb: 'Lift glossary',
      kicker: 'Glossary · in plain words',
      h1: 'Lift and elevator glossary: shaft, landing door, counterweight, brackets',
      lead: 'The lift shaft, or elevator hoistway, is the vertical space in which the car and the counterweight travel. The guide rails are fixed to its walls and, on every floor, so is the landing door with its sill: brackets are the metal supports that hold them in place. Below, each term in one sentence.',
      groups: [
        {
          title: 'The shaft and the installation',
          // [anchor, term, explanation, linked page]
          terms: [
            ['lift-shaft', 'Lift shaft (hoistway)', 'The vertical space in which the car and the counterweight travel, usually in masonry or concrete.', 'walls'],
            ['pit', 'Pit', 'The lower part of the shaft, below the floor of the lowest landing served by the car.'],
            ['headroom', 'Headroom', 'The upper part of the shaft, between the highest landing served by the car and the shaft ceiling.'],
            ['counterweight', 'Counterweight', 'The weight that balances the car, travelling in the opposite direction.'],
            ['counterweight-guide-rails', 'Counterweight guide rails', 'The rails the counterweight runs along, fixed to the shaft walls with brackets.', 'famGuides'],
            ['finished-floor-level', 'Finished floor level (quota zero)', 'The level of the landing floor, used as the reference for installation.'],
          ],
        },
        {
          title: 'The landing door',
          terms: [
            ['landing-door', 'Landing door', 'The lift door found on every floor of the building.', 'famDoors'],
            ['landing-sill', 'Sill (landing sill)', 'The floor profile of the landing door, along which the panels slide.', 'vidDoors'],
            ['car-sill', 'Car sill', 'The floor profile of the car door. During installation it is the reference from which the landing sill distance is measured.'],
            ['door-operator', 'Door operator', 'The mechanism that opens and closes the car door.'],
          ],
        },
        {
          title: 'Brackets and their adjustment',
          terms: [
            ['bracket', 'Bracket', 'The metal support that fixes the door components or the guide rails to the wall.', 'products'],
            ['support', 'Support (SU, SD, SC)', 'The part fixed to the wall in counterweight guide rail brackets: universal, offset or sliding.', 'famGuides'],
            ['joining-bracket', 'Joining bracket (SG)', 'The L-shaped part between the support and the counterweight guide rail.', 'famSg'],
            ['rail-clip', 'Rail clip (N1)', 'The clip that holds the rail against the SG bracket; the installation video uses two per rail.', 'vidGuides'],
            ['angular-adjustment', 'Angular adjustment', 'Being able to tilt the bracket to suit walls that are not straight.'],
            ['handed', 'Handed (DX / SX)', 'Available as a right-hand or left-hand version, mirror images of each other.'],
            ['slot', 'Slot, slotted hole', 'An elongated hole that lets the fixing be moved and adjusted.'],
            ['articulated-joint', 'Articulated joint', 'The point where the bracket turns to set the angle.', 'patent'],
            ['stiffening-rib', 'Stiffening rib', 'The folded edge that makes the bracket stiffer and stronger.'],
            ['extension-range', 'Extension range', 'How far the bracket can extend and be adjusted, for example 45 – 155 mm for SU 220 160 with SG 80 150.'],
          ],
        },
      ],
      source: 'The bracket terms are those of the 2027 technical catalogue.',
      faqTitle: 'Frequently asked questions',
      faq: [
        { q: 'What is a lift shaft?', a: 'It is the vertical space in which the car and the counterweight travel, called a hoistway in American English. It ends in the pit at the bottom and the headroom at the top; the guide rails are fixed to its walls and, on every floor, so is the landing door.' },
        { q: 'What does the elevator counterweight do?', a: 'It balances the weight of the car by travelling in the opposite direction. It runs along its own guide rails, fixed to the shaft walls with adjustable brackets.' },
        { q: 'What is the difference between the landing sill and the car sill?', a: 'The landing sill is the floor profile of the landing door, the car sill is the floor profile of the car door. The distance between the two is measured during installation: in the Panev bracket video it is 25–32 mm.' },
        { q: 'What are elevator guide rail brackets?', a: 'They are the metal supports that fix the guide rails to the shaft walls. The Panev ones for the counterweight consist of a support (SU, SD or SC) and an SG joining bracket that slides to set the distance from the wall.' },
      ],
    },
  },
};
