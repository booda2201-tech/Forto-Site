/** Shapes returned by the Forto backend (/api/*). Every response is wrapped in `ApiEnvelope`. */
export interface ApiEnvelope<T> {
  data: T;
  status: boolean;
  message: string | null;
  error: string | null;
}

export interface ApiUser {
  id: string;
  fullName: string;
  phone: string;
  gender: string;
  email: string;
}

export interface AuthResult {
  token: string;
  user: ApiUser;
}

export type BookingMode = 'Day' | 'TimeSlot';
export type PriceRule = 'Required' | 'Optional' | 'OnBooking';

export interface ApiService {
  id: number;
  centerId: number;
  name: string;
  /** Left empty (null) when the price is only agreed on the spot. */
  price: number | null;
  durationMinutes: number | null;
  isActive: boolean;
}

export interface ApiWorkingHour {
  dayOfWeek: string;
  isClosed: boolean;
  openTime: string | null;
  closeTime: string | null;
}

export interface ApiCenter {
  id: number;
  branchId: number;
  name: string;
  bookingMode: BookingMode;
  priceRule: PriceRule;
  maxConcurrentCars: number;
  isActive: boolean;
  workingHours: ApiWorkingHour[];
  services: ApiService[];
}

export interface ApiBranch {
  id: number;
  name: string;
  address: string;
  mapUrl: string;
  phones: string[];
  isActive: boolean;
  centers: ApiCenter[];
}

export interface AvailabilitySlot {
  start: string;
  end: string;
  remainingCars: number;
}

export interface AvailabilityDay {
  date: string;
  isOpen: boolean;
  remainingCars: number;
}

export interface Availability {
  centerId: number;
  bookingMode: BookingMode;
  durationMinutes: number | null;
  date: string | null;
  slots: AvailabilitySlot[];
  days: AvailabilityDay[];
}

export interface ApiProduct {
  id: number;
  name: string;
  description: string | null;
  price: number | null;
  isAvailable: boolean;
  imageUrl: string | null;
}

export interface VehicleType {
  id: number;
  name: string;
}

export interface ApiVehicle {
  id: number;
  brandModel: string;
  manufactureYear: number | null;
  plateNumber: string | null;
  color: string | null;
  vehicleTypeId: number | null;
  vehicleType: string | null;
  isActive?: boolean;
}

export interface VehicleInput {
  brandModel: string;
  manufactureYear: number | null;
  plateNumber: string | null;
  color: string | null;
  vehicleTypeId: number | null;
}

export interface BookingInput {
  centerId: number;
  serviceIds: number[];
  /** yyyy-MM-dd */
  date: string;
  /** HH:mm, only for centers that book by time slot. */
  startTime: string | null;
  source: 'Website';
  vehicleId: number;
}

export interface RegisterInput {
  fullName: string;
  phone: string;
  gender: 'Male' | 'Female';
  email: string;
  password: string;
}
