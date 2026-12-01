var map;
$(document).ready(function () {
  map = new GMaps({
    el: '#map',
    lat: 18.48559,
    lng: -72.31396
  });
  map.addMarker({
    lat: 40.4855,
    lng: -72.313958,
  });
});