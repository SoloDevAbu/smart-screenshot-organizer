import { useWindowDimensions } from 'react-native';

/** Two columns would break or cut off names when the text of the phone is very large. */
export const useOneColumn = () => useWindowDimensions().fontScale > 1.5;
