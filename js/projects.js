/**
 * Portfolio & project catalog for jacksonmarquez.com.
 *
 * Adding a new STL centerpiece or project page:
 *   1. Drop your .STL file into ./uploads/
 *   2. Duplicate an entry in PROJECTS below with a unique `slug` and `num`.
 *      It will automatically appear in the Projects index, get its own
 *      dedicated page at #/projects/<slug>, and cycle on the main 3D stage
 *      whenever `featured: true` and `stl` is set.
 */

export const PROFILE = {
  name: 'Jackson Marquez',
  monogram: 'JM',
  domain: 'jacksonmarquez.com',
  email: 'jackson.marquez@usc.edu',
  headline: '4th Year Mechanical Engineering — University of Southern California',
  location: 'San Carlos, CA',
  focus: 'Design engineering — automotive & robotics',
  availability: 'Looking to work in the Bay Area',
  bio: [
    'Mechanical engineering senior at the University of Southern California focused on hands-on mechanical design, CAD modeling, and manufacturable hardware for automotive and robotics systems.',
    'This site is built around the parts themselves — raw STL geometry straight from CAD, inspectable in real time alongside breakdowns of individual assemblies and projects.'
  ],
  capabilities: [
    {
      label: 'Design & CAD',
      items: ['Parametric solid modeling', 'Enclosure & housing design', 'Design for manufacturing (DFM)', 'Assembly & tolerance stackups']
    },
    {
      label: 'Focus Areas',
      items: ['Automotive powertrains & packaging', 'Electromechanical housings', 'Robotics mechanisms & actuation', 'Rapid prototyping & iteration']
    },
    {
      label: 'Location & Availability',
      items: ['Based in San Carlos, CA / Los Angeles, CA', 'USC — B.S. Mechanical Engineering (4th Year)', 'Seeking full-time roles in the Bay Area']
    }
  ]
};

export const PROJECTS = [
  {
    slug: '3-phase-motor-housing',
    num: '01',
    title: '3-Phase Motor Housing',
    shortTitle: '3-Phase Housing',
    desc: 'Machined front cover for a 3-phase electric motor',
    tag: 'Automotive',
    year: '2026',
    featured: true,
    stl: {
      src: './uploads/front_3phase_cover02.STL',
      filename: 'front_3phase_cover02.STL',
      subtitle: 'Front cover — 3-phase motor housing',
      // Initial orientation in radians [x, y, z] so the machined front face reads clearly
      rotation: [-Math.PI / 2, 0, 0]
    },
    overview:
      'Front housing cover designed for a 3-phase electric motor assembly. Modeled directly for rigid mounting, concentric bearing alignment, and clean external packaging with direct export from CAD to manufacturable STL/STEP geometry.',
    highlights: [
      'Front cover geometry engineered to enclose and align a 3-phase electric motor assembly.',
      'Structured mounting flange and stepped inner profile built for repeatability and service access.',
      'Direct interactive STL inspection below — drag to orbit, scroll to zoom, or toggle hash & wireframe inspection modes.'
    ],
    specs: [
      { label: 'Component', value: 'Front Motor Cover' },
      { label: 'System', value: '3-Phase Electric Drive' },
      { label: 'Domain', value: 'Automotive' },
      { label: 'Year', value: '2026' },
      { label: 'Source File', value: 'front_3phase_cover02.STL' }
    ]
  }
];

export function getFeaturedModels() {
  return PROJECTS.filter((p) => p.featured && p.stl?.src).map((p) => ({
    slug: p.slug,
    num: p.num,
    name: p.shortTitle || p.title,
    title: p.title,
    desc: p.stl.subtitle || p.desc,
    filename: p.stl.filename,
    tag: p.tag,
    year: p.year,
    src: p.stl.src,
    rotation: p.stl.rotation || [-Math.PI / 2, 0, 0]
  }));
}

export function getProjectBySlug(slug) {
  return PROJECTS.find((p) => p.slug === slug) || null;
}
