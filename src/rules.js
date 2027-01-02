// What happens where one thing meets another. Plain data: change a number, call seam.refresh().
//
// Lengths are shares of the SMALLER piece's size, so a pebble gets a pebble's joint.
//
// width    how far the two shapes reach for each other
// round    1: a soft fillet (snow lies against stone)   0: a flat, broken bevel (stone against stone)
// climb    how much further up the ground's material goes than its shape, as a share of the joint (0 to 1)
// edge     how many bumps the joint's edge has across one piece
// lee, wind   the width on the sheltered side, and on the side the wind hits
// over     the width under an overhang
// scour    how deep the wind digs in front of a piece
// shade, shadeR   how dark the contact gets, and how far that reaches
// crack    a thin dark line where two hard things press together
// cap      how readily the ground's material lies on top of the piece (0: never)
// wet, wetDark   the damp band above the ground, and how dark it is
// fill     how much of the ground's material collects in the crack between two pieces

const plain = { width: 0.02, round: 0.3, climb: 0, edge: 9, lee: 1, wind: 1, over: 1, scour: 0, shade: 0.5, shadeR: 0.1, crack: 0, cap: 0, wet: 0, wetDark: 0, fill: 0 };

export const RULES = {
	'sandstone+meadow': { ...plain, width: 0.135, round: 0.85, climb: 0.52, edge: 6, shade: 0.55, shadeR: 0.2, cap: 0.42, wet: 0.1, wetDark: 0.3 },
	'stone+meadow': { ...plain, width: 0.135, round: 0.85, climb: 0.52, edge: 6, shade: 0.55, shadeR: 0.2, cap: 0.42, wet: 0.1, wetDark: 0.3 },
	'sandstone+sand': { ...plain, width: 0.085, round: 0.8, climb: 0.21, edge: 6, shade: 0.44, shadeR: 0.16 },
	'wood+meadow': { ...plain, width: 0.1, round: 0.85, climb: 0.1, edge: 6, shade: 0.4, shadeR: 0.14 },
	'stone+stone': { ...plain, width: 0.03, shade: 0.55, shadeR: 0.12, crack: 0.02, fill: 0.8 },
	'wood+stone': { ...plain, width: 0.012, round: 0, edge: 8, shade: 0.6, shadeR: 0.14, crack: 0.02, fill: 0.6 },
	'wood+wood': { ...plain, width: 0.012, round: 0, edge: 8, shade: 0.6, shadeR: 0.14, crack: 0.02, fill: 0.6 },
	'stone+snow': { ...plain, width: 0.19, round: 1, climb: 0.34, edge: 3, lee: 1.9, wind: 0.45, over: 0.35, scour: 0.12, shade: 0.25, shadeR: 0.14, cap: 1, wet: 0.05, wetDark: 0.2 },
	'wood+snow': { ...plain, width: 0.16, round: 1, climb: 0.34, edge: 3, lee: 2, wind: 0.5, over: 0.3, scour: 0.08, shade: 0.25, shadeR: 0.14, cap: 1, wet: 0.05, wetDark: 0.25 },
	'stone+sand': { ...plain, width: 0.14, round: 1, climb: 0.34, edge: 4, lee: 1.8, wind: 0.6, over: 0.4, scour: 0.12, shade: 0.35, shadeR: 0.14, wet: 0, wetDark: 0 },
	'wood+sand': { ...plain, width: 0.16, round: 1, climb: 0.36, edge: 4, lee: 1.8, wind: 0.6, over: 0.4, scour: 0.1, shade: 0.35, shadeR: 0.14 },
	'stone+dunes': { ...plain, width: 0.1, round: 1, climb: 0.05, edge: 4, over: 0.5, shade: 0.3, shadeR: 0.14 },
	'wood+dunes': { ...plain, width: 0.1, round: 1, climb: 0.05, edge: 4, over: 0.5, shade: 0.3, shadeR: 0.14 },
	'stone+moss': { ...plain, width: 0.09, round: 0.8, climb: 0.55, edge: 5, over: 0.4, shade: 0.45, shadeR: 0.14, cap: 0.6, wet: 0.1, wetDark: 0.2 },
	'wood+moss': { ...plain, width: 0.1, round: 0.8, climb: 0.6, edge: 5, over: 0.4, shade: 0.45, shadeR: 0.14, cap: 0.75, wet: 0.1, wetDark: 0.2 },
	'stone+soil': { ...plain, width: 0.08, round: 0.8, climb: 0.34, edge: 6, lee: 1.2, wind: 0.9, over: 0.6, shade: 0.45, shadeR: 0.12, wet: 0.05, wetDark: 0.15 },
	'wood+soil': { ...plain, width: 0.08, round: 0.8, climb: 0.34, edge: 6, lee: 1.2, wind: 0.9, over: 0.6, shade: 0.45, shadeR: 0.12, wet: 0.05, wetDark: 0.15 },
};

export const ORDER = [ 'width', 'round', 'climb', 'edge', 'lee', 'wind', 'over', 'scour', 'shade', 'shadeR', 'crack', 'cap', 'wet', 'wetDark', 'fill' ];

/** the rule for two kinds, whichever way round they are named; anything unnamed is a plain hard contact */
export const ruleFor = ( rules, a, b ) => rules[ `${ a }+${ b }` ] ?? rules[ `${ b }+${ a }` ] ?? plain;
