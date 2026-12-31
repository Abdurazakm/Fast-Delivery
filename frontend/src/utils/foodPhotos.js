// Food pictures live in public/food. To use your own photo, replace the file
// with the same name (square, .webp).
const photoUrl = (name) => `/food/${name}.webp`;

const FOOD_PHOTOS = {
  ertib: "ertib",
  wrap: "wrap",
  fetira: "fetira",
  donut: "donut",
  sambusa: "sambusa",
  boiled_egg: "boiled-egg",
};

export const itemPhoto = ({ foodType }) =>
  photoUrl(FOOD_PHOTOS[foodType] || FOOD_PHOTOS.ertib);
