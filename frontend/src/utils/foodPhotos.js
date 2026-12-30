// Food photos live in public/food. To use your own photo, replace the file with
// the same name (square, .webp) and remove its line from PHOTO_CREDITS below.
export const photoUrl = (name) => `/food/${name}.webp`;

const FOOD_PHOTOS = {
  ertib: "ertib",
  wrap: "wrap",
  fetira: "fetira",
  donut: "donut",
  sambusa: "sambusa",
  boiled_egg: "boiled-egg",
};

export function itemPhoto({ foodType, ertibType }) {
  const name = FOOD_PHOTOS[foodType] || FOOD_PHOTOS.ertib;
  const hasSpecialPhoto = foodType === "ertib" || foodType === "wrap";
  return photoUrl(
    hasSpecialPhoto && ertibType === "special" ? `${name}-special` : name,
  );
}

const LICENCES = {
  "CC BY 2.0": "https://creativecommons.org/licenses/by/2.0/",
  "CC BY-SA 2.0": "https://creativecommons.org/licenses/by-sa/2.0/",
  "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
};

// The stand-in photos are free to use only while their authors are credited.
export const PHOTO_CREDITS = [
  ["ertib", "Ertib", "homemade falafel", "Stacy Spensley", "CC BY 2.0", "https://www.flickr.com/photos/21001756@N06/4873884885"],
  ["ertib-special", "Special Ertib", "Dada Falafel", "eekim", "CC BY 2.0", "https://www.flickr.com/photos/63669472@N00/4544068007"],
  ["wrap", "Wrap", "Falafel wrap", "SaucyGlo", "CC BY 2.0", "https://www.flickr.com/photos/67238971@N04/6299900803"],
  ["wrap-special", "Special Wrap", "Falafel wraps", "Cardinator25", "CC BY 2.0", "https://www.flickr.com/photos/188077531@N05/52245125525"],
  ["fetira", "Fetira", "Anda Paratha", "Vinodbarc", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:Anda_Paratha.jpg"],
  ["donut", "Donut", "Two glazed Krispy Kreme donuts", "Famartin", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:2021-07-14_15_19_59_Two_glazed_Krispy_Kreme_donuts_in_the_Dulles_section_of_Sterling,_Loudoun_County,_Virginia.jpg"],
  ["sambusa", "Sambusa", "Queen of Sheba - Sambusa", "Edsel L", "CC BY-SA 2.0", "https://www.flickr.com/photos/27119975@N00/3730519274"],
  ["boiled-egg", "Boiled Egg", "Arrautza egosiak", "Gaztarrotz", "CC BY-SA 4.0", "https://commons.wikimedia.org/wiki/File:Arrautza_egosiak.jpg"],
].map(([file, food, title, author, licence, source]) => ({
  file,
  food,
  title,
  author,
  licence,
  licenceUrl: LICENCES[licence],
  source,
}));
